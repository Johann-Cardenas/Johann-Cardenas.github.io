/* ============================================================
   Stride Lab — DOM controller.

   One controller, deliberately. The engine under src/engine is pure
   and testable; this file is the impure half — the DOM, the files,
   the workers — and keeping the boundary in one place is what makes
   the other half worth having.
   ============================================================ */

import { analyzeFile, STAGES } from './src/ui/pipeline.js';
import { gaitCycleCurves } from './src/engine/analyze.js';
import { runEngine } from './src/ui/engine.js';
import { synthGait } from './src/synth/gait.js';
import { METRICS, METRIC_BY_ID, DIMENSIONS } from './src/engine/metrics/catalog.js';
import { REFERENCE_BY_ID } from './src/engine/scoring/references.js';
import { bandFor } from './src/engine/scoring/norms.js';
import { scoreValue, scoreAnalysis } from './src/engine/scoring/score.js';
import { movementTimeline, timelineIndex } from './src/engine/scoring/movement.js';
import { createPlaybackClock } from './src/ui/playback.js';
import { playbackReliability, poseTrail } from './src/ui/pose-reliability.js';
import { displayPose } from './src/ui/display.js';
import { EXERCISE_BY_ID } from './src/engine/recommend/exercises.js';
import { CANONICAL, ASYMMETRY_ATTENTION, ASYMMETRY_NOTABLE, indexAtTime, meetsFps } from './src/engine/types.js';
import { toImage } from './src/engine/calib/plane.js';
import { adaptFrame } from './src/engine/pose/skeleton.js';
import { APP_VERSION } from './src/engine/version.js';
import * as store from './src/ui/store.js';
import { DEMOS, DEMO_BY_ID } from './src/ui/demos.js';
import { bestMotionWindow } from './src/ui/propose.js';
import { drawOverlay, anglesFor, fitCanvas, contain } from './src/ui/overlay.js';
import { drawGaitCycle, drawRangeBar, drawSparkline, drawStrideDots, drawScoreBar, drawWorkBars, drawSweep, themeFrom } from './src/ui/charts.js';
import {
    fmt, fmtWithCi, fmtUnit, fmtBytes, fmtDateTime, convert, cmToFeetInches, heightToCm,
    paceFromSpeed, announce, errorFor, CONFIDENCE_COPY, STATUS_GLYPH, STATUS_COPY
} from './src/ui/format.js';

const $ = (id) => document.getElementById(id);

/**
 * An info icon that opens a short note. A <details> element, so it works by
 * touch and keyboard with no handler and is announced as expandable; one
 * document listener closes the others and keeps the popover on screen.
 */
function tip(text, label = 'More information') {
    const d = document.createElement('details');
    d.className = 'sl-tip';
    const s = document.createElement('summary');
    s.setAttribute('aria-label', label);
    s.title = label;
    s.innerHTML = '<i class="fas fa-info-circle" aria-hidden="true"></i>';
    d.appendChild(s);
    const body = document.createElement('div');
    body.className = 'sl-tip-body';
    if (Array.isArray(text)) {
        for (const t of text) { const p = document.createElement('p'); p.textContent = t; body.appendChild(p); }
    } else body.textContent = text;
    d.appendChild(body);
    return d;
}
document.addEventListener('toggle', (e) => {
    const d = e.target;
    if (!(d instanceof HTMLDetailsElement) || !d.classList.contains('sl-tip') || !d.open) return;
    for (const o of document.querySelectorAll('details.sl-tip[open]')) if (o !== d) o.open = false;
    const b = d.querySelector('.sl-tip-body');
    b.style.transform = '';
    const r = b.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    let dx = 0;
    if (r.right > vw - 8) dx = vw - 8 - r.right;
    if (r.left + dx < 8) dx = 8 - r.left;
    if (dx) b.style.transform = `translateX(${dx}px)`;
}, true);
document.addEventListener('click', (e) => {
    for (const o of document.querySelectorAll('details.sl-tip[open]')) if (!o.contains(e.target)) o.open = false;
});
const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
};

const S = {
    file: null,
    videoUrl: null,
    result: null,
    demo: null,
    demoId: null,
    units: 'metric',
    trim: { start: 0, end: 0, duration: 0 },
    playing: false,
    canceled: false,
    running: false,
    recorder: null,
    history: [],
    compareIds: []
};

/* ============================================================
   Boot
   ============================================================ */

document.addEventListener('DOMContentLoaded', init);

async function init() {
    $('sl-version').textContent = `v${APP_VERSION}`;
    wireTopbar();
    wireProfile();
    wireCapture();
    wirePlayer();
    wireDock();
    wireSheet();
    wireExports();
    drawEmptyArt();

    const p = await store.activeProfile().catch(() => null);
    if (p) applyProfile(p);
    S.units = await store.getSetting('units', 'metric');
    $('sl-units').value = S.units;
    applyUnits();
    refreshStorage();
    await refreshHistory();
    renderStages(null);

    /* A shared link carries its payload after the '#', which is never sent to
       any server. Read it if there is one — and again if one arrives later.
       Pasting a share link into the address bar of a tab already showing this
       page changes only the fragment, so the browser fires `hashchange` and
       does NOT reload: reading it once at startup meant that link silently did
       nothing. */
    await readShareHash();
    window.addEventListener('hashchange', readShareHash);

    registerServiceWorker();
}

function registerServiceWorker() {
    if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
    /* Not on a local dev server. A worker that serves the shell from cache is
       exactly right in production and exactly wrong while editing the files it
       cached: every reload would show the previous save. */
    if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) return;
    navigator.serviceWorker.register('sw.js', { scope: './' })
        .catch(() => { /* offline is a bonus, not a requirement */ });
}

/* ============================================================
   Top bar, profile, units
   ============================================================ */

function wireTopbar() {
    $('sl-units').addEventListener('change', async (e) => {
        S.units = e.target.value;
        await store.setSetting('units', S.units);
        applyUnits();
        if (S.result) renderResult(S.result);
    });
    $('sl-run').addEventListener('click', () => startAnalysis());
    wireDemoPickers();
    $('sl-save').addEventListener('click', exportBundle);
    $('sl-open').addEventListener('click', () => $('sl-import-file').click());
    $('sl-import-file').addEventListener('change', async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        try {
            const r = await store.importBundle(f);
            toast(`Imported ${r.imported} analysis${r.imported === 1 ? '' : 'es'}.`);
            await refreshHistory();
        } catch (err) {
            toast(`That file could not be read. ${err.message}`);
        }
        e.target.value = '';
    });
}

/**
 * The two demo pickers — one in the top bar, one in the empty state.
 *
 * Both are filled from the catalog rather than from markup, so a demo
 * cannot exist in the list and not in the code, or the reverse. They are kept
 * in step with each other because they are two views of one choice, and a
 * visitor who picks the filmed clip in the empty state and then looks up at
 * the top bar should not find it disagreeing with them.
 */
function wireDemoPickers() {
    const picks = [$('sl-demo-pick'), $('sl-demo-pick2')].filter(Boolean);
    for (const sel of picks) {
        sel.innerHTML = '';
        for (const d of DEMOS) {
            const o = document.createElement('option');
            o.value = d.id;
            o.textContent = d.menuLabel;
            sel.appendChild(o);
        }
        sel.value = DEMOS[0].id;
        sel.addEventListener('change', () => {
            for (const other of picks) other.value = sel.value;
            describeDemo();
        });
    }
    for (const id of ['sl-demo', 'sl-demo2']) {
        const b = $(id);
        if (b) b.addEventListener('click', () => runDemo(picks[0] ? picks[0].value : DEMOS[0].id));
    }
    describeDemo();
}

/** One line under the empty-state buttons saying what the selected demo is. */
function describeDemo() {
    const note = $('sl-demo-note');
    if (!note) return;
    const sel = $('sl-demo-pick') || $('sl-demo-pick2');
    const d = DEMO_BY_ID[sel ? sel.value : DEMOS[0].id];
    if (!d) { note.textContent = ''; return; }
    note.textContent = d.kind === 'video'
        ? `${d.summary} ${fmtBytes(d.bytes)}, decoded on your device.`
        : d.summary;
}

function applyUnits() {
    const imperial = S.units === 'imperial';
    $('sl-height-metric').hidden = imperial;
    $('sl-height-imperial').hidden = !imperial;
    $('sl-mass-unit').textContent = imperial ? 'lb' : 'kg';
    $('sl-speed-unit').textContent = imperial ? 'mph' : 'm/s';
}

function wireProfile() {
    for (const id of ['sl-height-cm', 'sl-height-ft', 'sl-height-in', 'sl-mass', 'sl-sex', 'sl-speed', 'sl-surface', 'sl-view']) {
        $(id).addEventListener('change', () => { saveProfile(); updateRunEnabled(); });
    }
    $('sl-surface').addEventListener('change', syncSurfaceHelp);
}

/* Kept out of the listener so it can also be called after the surface is set
   from code — a demo, or a restored profile — without dispatching a synthetic
   `change`, which would write the demo's numbers over the visitor's own
   stored profile. */
function syncSurfaceHelp() {
    const treadmill = $('sl-surface').value === 'treadmill';
    $('sl-speed-field').style.opacity = treadmill ? '1' : '0.65';
    $('sl-speed-help').textContent = treadmill
        ? 'Used for speed, step length and mechanical work. Left empty, a side view estimates it from the standing foot.'
        : 'Optional overground — speed is measured from travel.';
}

/* ---------- the demo borrows the form, and gives it back ----------
   A filmed demo has to put ITS runner's height, mass and belt speed into the
   left rail, because those are the inputs that produced the report on screen
   and a rail disagreeing with the report is worse than no rail at all. But
   they are somebody else's numbers. They are written with `.value` and never
   with a dispatched `change`, so the stored profile is untouched, and the
   visitor's own entries are put back the moment the demo is left. */
const PROFILE_FIELDS = ['sl-height-cm', 'sl-height-ft', 'sl-height-in', 'sl-mass', 'sl-sex', 'sl-speed', 'sl-surface', 'sl-view'];
let profileStash = null;

function stashProfileFields() {
    if (profileStash) return;   /* one demo after another must not stash the demo */
    profileStash = Object.fromEntries(PROFILE_FIELDS.map(id => [id, $(id).value]));
}

function restoreProfileFields() {
    if (!profileStash) return;
    for (const id of PROFILE_FIELDS) $(id).value = profileStash[id];
    profileStash = null;
    syncSurfaceHelp();
    updateRunEnabled();
}

function applyStatedProfile(stated) {
    $('sl-height-cm').value = String(Math.round(stated.heightM * 100));
    const fi = cmToFeetInches(stated.heightM * 100);
    $('sl-height-ft').value = String(fi.feet);
    $('sl-height-in').value = String(fi.inches);
    $('sl-mass').value = String(S.units === 'imperial' ? Math.round(stated.massKg * 2.20462) : Math.round(stated.massKg));
    $('sl-surface').value = stated.surface;
    $('sl-speed').value = stated.speedMs == null ? ''
        : (S.units === 'imperial' ? (stated.speedMs * 2.23694).toFixed(1) : stated.speedMs.toFixed(2));
    $('sl-view').value = stated.view || 'auto';
    syncSurfaceHelp();
    updateRunEnabled();
}

function applyProfile(p) {
    if (p.heightCm) {
        $('sl-height-cm').value = Math.round(p.heightCm);
        const fi = cmToFeetInches(p.heightCm);
        $('sl-height-ft').value = fi.feet;
        $('sl-height-in').value = fi.inches;
    }
    if (p.massKg) $('sl-mass').value = S.units === 'imperial' ? Math.round(p.massKg * 2.20462) : Math.round(p.massKg);
    if (p.sex) $('sl-sex').value = p.sex;
    S.profileId = p.id;
}

function heightCm() {
    if (S.units === 'imperial') return heightToCm($('sl-height-ft').value || 0, $('sl-height-in').value || 0);
    return Number($('sl-height-cm').value) || 0;
}

/** Body mass in kg, or null. Required for the spring-mass stiffness model. */
function massKg() {
    const raw = Number($('sl-mass').value);
    if (!Number.isFinite(raw) || raw <= 0) return null;
    return S.units === 'imperial' ? raw / 2.20462 : raw;
}

function speedMs() {
    const raw = Number($('sl-speed').value);
    if (!Number.isFinite(raw) || raw <= 0) return null;
    return S.units === 'imperial' ? raw / 2.23694 : raw;
}

async function saveProfile() {
    const massRaw = Number($('sl-mass').value);
    const p = await store.saveProfile({
        id: S.profileId,
        heightCm: heightCm(),
        massKg: Number.isFinite(massRaw) && massRaw > 0 ? (S.units === 'imperial' ? massRaw / 2.20462 : massRaw) : null,
        sex: $('sl-sex').value,
        units: S.units,
        createdAt: Date.now()
    });
    S.profileId = p.id;
}

function updateRunEnabled() {
    const h = heightCm();
    $('sl-run').disabled = S.running || !S.file || !(h >= 120 && h <= 220);
}

/* ============================================================
   Capture
   ============================================================ */

function wireCapture() {
    const drop = $('sl-drop');
    $('sl-pick').addEventListener('click', () => $('sl-file').click());
    $('sl-pick2').addEventListener('click', () => $('sl-file').click());
    $('sl-file').addEventListener('change', (e) => { if (e.target.files[0]) acceptFile(e.target.files[0]); });
    $('sl-clearfile').addEventListener('click', clearFile);
    $('sl-record').addEventListener('click', startCamera);
    $('sl-cam-cancel').addEventListener('click', stopCamera);
    $('sl-cam-shoot').addEventListener('click', toggleRecording);

    ['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, (e) => {
        e.preventDefault(); drop.classList.add('is-over');
    }));
    ['dragleave', 'drop'].forEach(t => drop.addEventListener(t, (e) => {
        e.preventDefault(); drop.classList.remove('is-over');
    }));
    drop.addEventListener('drop', (e) => {
        const f = e.dataTransfer.files[0];
        if (f) acceptFile(f);
    });

    $('sl-trim-start').addEventListener('input', onTrim);
    $('sl-trim-end').addEventListener('input', onTrim);
}

/**
 * @param {File} file
 * @param {{demo?: object}} [opts] the demo this file came from, if any. A demo
 *   brings its own stated profile and a fixed analysis window; a file the
 *   visitor chose brings neither, and hands the rail back to them.
 */
async function acceptFile(file, opts = {}) {
    if (!/^video\//.test(file.type) && !/\.(mp4|mov|m4v|webm)$/i.test(file.name)) {
        toast('That does not look like a video. MP4 or MOV from a phone camera works best.');
        return;
    }
    clearFile(true);
    if (opts.demo) {
        stashProfileFields();
        applyStatedProfile(opts.demo.stated);
        S.demoId = opts.demo.id;
    } else {
        restoreProfileFields();
        S.demoId = null;
    }
    S.file = file;
    S.videoUrl = URL.createObjectURL(file);
    $('sl-filename').textContent = `${file.name} · ${fmtBytes(file.size)}`;
    $('sl-filecard').hidden = false;
    $('sl-drop').hidden = true;
    await preflight(file);
    await showTrim(opts.demo ? opts.demo.window : null);
    updateRunEnabled();
}

function clearFile(silent) {
    stopPlayer();
    if (S.videoUrl) URL.revokeObjectURL(S.videoUrl);
    S.file = null; S.videoUrl = null;
    $('sl-filecard').hidden = true;
    $('sl-drop').hidden = false;
    $('sl-checks').innerHTML = '';
    if (!silent) {
        S.demoId = null;
        restoreProfileFields();
        showStage('empty');
        updateRunEnabled();
    }
}

/**
 * Pre-flight. Everything checkable before spending compute is checked before
 * spending compute, and the failures that matter are stated in terms of what
 * to do rather than what went wrong.
 */
async function preflight(file) {
    const list = $('sl-checks');
    list.innerHTML = '';
    const add = (cls, text) => { const li = el('li', cls, text); list.appendChild(li); };

    const v = document.createElement('video');
    v.src = S.videoUrl; v.muted = true; v.preload = 'metadata';
    await new Promise(res => { v.onloadedmetadata = res; v.onerror = res; });

    const dur = v.duration || 0;
    /* videoWidth/videoHeight are the DISPLAY dimensions: the element applies the
       rotation the container asks for. The probe below reports the coded size,
       and the two disagreeing is exactly what a portrait recording looks like. */
    let w = v.videoWidth, h = v.videoHeight;
    S.trim.duration = dur;

    if (dur < 2) add('bad', `${dur.toFixed(1)} s is too short. Record at least three seconds so several strides are visible.`);
    else if (dur < 3) add('warn', `${dur.toFixed(1)} s gives only two or three strides. Longer is better.`);
    else if (dur > 20) add('warn', `${dur.toFixed(0)} s is long. The best six-second window will be proposed below.`);
    else add('ok', `${dur.toFixed(1)} s of video`);

    const shortSide = Math.min(w, h);
    if (shortSide < 480) add('warn', `${w} x ${h} — below 480 on the short side, so landmark accuracy degrades.`);
    else add('ok', `${w} x ${h}${h > w ? ' portrait' : ' landscape'}`);

    /* Frame rate is measured from the decoded timestamps, not read from the
       container, because container metadata about frame rate is routinely
       wrong on phone video. Probe it properly. */
    try {
        const { probe } = await import('./src/engine/decode/frames.js');
        const info = await probe(file);
        if (info.path === 'webcodecs' && Number.isFinite(info.fps)) {
            if (!meetsFps(info.fps, 30)) add('bad', `${info.fps.toFixed(0)} fps. Below 30 fps nothing here can be measured — record at 60 or higher.`);
            else if (!meetsFps(info.fps, 60)) add('warn', `${info.fps.toFixed(0)} fps. Contact time will be an average over all strides, from a side view with ten or more of them; 120 fps times each one.`);
            else if (!meetsFps(info.fps, 120)) add('ok', `${info.fps.toFixed(0)} fps — timing shown with a wider interval`);
            else add('ok', `${info.fps.toFixed(0)} fps — full timing precision`);
            if (info.rotationDeg) {
                add('ok', `stored ${info.codedWidth} x ${info.codedHeight} with a ${info.rotationDeg}° turn — it will be rotated upright before analysis`);
            }
            if (info.mirrored) {
                add('warn', 'this clip is mirrored in its metadata; it will be un-mirrored so left and right are not swapped');
            }
        } else {
            add('warn', `This browser will decode by playback rather than frame by frame (${info.reason || 'no WebCodecs'}). Timing precision is reduced.`);
        }
    } catch {
        add('warn', 'The frame rate could not be read before analysis. It will be measured during it.');
    }
}

/* ---------- camera ---------- */

let camStream = null, camChunks = [];

async function startCamera() {
    try {
        camStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: 'environment', width: { ideal: 1920 }, frameRate: { ideal: 120 } },
            audio: false
        });
    } catch {
        toast('The camera could not be opened. You can still choose a file.');
        return;
    }
    const v = $('sl-cam');
    v.srcObject = camStream;
    await v.play().catch(() => { });
    showStage('camera');

    const track = camStream.getVideoTracks()[0];
    const s = track.getSettings();
    $('sl-cam-hint').textContent = s.frameRate
        ? `${s.width}x${s.height} at ${Math.round(s.frameRate)} fps. ${s.frameRate < 60 ? 'Raise the frame rate in the camera app for timing measurements.' : 'Good for timing.'}`
        : 'Fill the outline, whole body in frame';
    drawFramingGuide();
}

function drawFramingGuide() {
    const v = $('sl-cam'), c = $('sl-cam-guide');
    if (!camStream) return;
    const r = v.getBoundingClientRect();
    const ctx = fitCanvas(c, r.width, r.height);
    ctx.clearRect(0, 0, r.width, r.height);
    /* A silhouette box the runner should fill: 70% of frame height, centered.
       This is a metric-accuracy feature, not decoration — subject size in frame
       drives landmark quality and the pixel-to-meter scale. */
    const bh = r.height * 0.72, bw = bh * 0.42;
    ctx.strokeStyle = 'rgba(34,211,209,0.85)';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.strokeRect((r.width - bw) / 2, (r.height - bh) / 2, bw, bh);
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(232,238,249,0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, r.height / 2); ctx.lineTo(r.width, r.height / 2);
    ctx.stroke();
    if (camStream) requestAnimationFrame(drawFramingGuide);
}

/**
 * Record from the camera.
 *
 * Worth knowing, because it decides which decoder every in-app recording gets:
 * `MediaRecorder` writes a FRAGMENTED container — samples live in `moof`/`trun`
 * boxes rather than in the `moov` sample table — and it cannot write anything
 * else, because it is describing a stream whose length it does not yet know.
 * The demuxer here reads sample tables, recognizes the fragmented layout and
 * says so (`reason: 'fragmented'`), so a clip recorded in this app always takes
 * the `<video>` playback decoder rather than the WebCodecs fast path. That is
 * correct and it is flagged to the user as reduced timing precision — but it is
 * also why the playback decoder dropping four fifths of its frames (D40)
 * mattered as much as it did: it was the path this feature always uses.
 *
 * Preferring mp4 over webm in the list below therefore buys no speed. It is
 * kept because an mp4 is the more portable thing for somebody to keep.
 */
function toggleRecording() {
    if (S.recorder && S.recorder.state === 'recording') {
        S.recorder.stop();
        return;
    }
    if (!camStream) { toast('The camera is not open.'); return; }
    camChunks = [];
    const mime = ['video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t));
    try {
        S.recorder = new MediaRecorder(camStream, mime ? { mimeType: mime, videoBitsPerSecond: 12e6 } : undefined);
    } catch (err) {
        toast(`This browser would not start a recording (${err && err.message || err}). You can still choose a file.`);
        return;
    }
    const startedAt = performance.now();
    S.recorder.ondataavailable = (e) => { if (e.data.size) camChunks.push(e.data); };
    S.recorder.onerror = () => { toast('The recording failed part way through.'); stopCamera(); };
    S.recorder.onstop = async () => {
        /* The recorder's own negotiated type, not the first chunk's: a chunk
           may carry an empty type, and if nothing was recorded at all there is
           no chunk to ask. */
        const type = S.recorder.mimeType || (camChunks[0] && camChunks[0].type) || 'video/webm';
        const heldMs = performance.now() - startedAt;
        if (!camChunks.length) {
            stopCamera();
            toast('Nothing was recorded. Hold the button long enough for a few strides — three seconds or more.');
            return;
        }
        const blob = new Blob(camChunks, { type });
        stopCamera();
        const ext = /mp4/.test(type) ? 'mp4' : 'webm';
        if (heldMs < 2000) {
            toast(`That clip is only ${(heldMs / 1000).toFixed(1)} s. Three seconds or more gives enough strides to measure.`);
        }
        await acceptFile(new File([blob], `recording.${ext}`, { type }));
    };
    S.recorder.start();
    $('sl-cam-shoot').innerHTML = '<i class="fas fa-stop"></i> Stop';
}

function stopCamera() {
    if (camStream) camStream.getTracks().forEach(t => t.stop());
    camStream = null;
    $('sl-cam').srcObject = null;
    $('sl-cam-shoot').innerHTML = '<i class="fas fa-circle"></i> Record';
    if (!S.file) showStage('empty');
}

/* ---------- trim ---------- */

/**
 * @param {{startS:number, endS:number}} [fixed] a committed window. A demo
 *   supplies one so that it answers the same thing twice; a proposal that
 *   moved with the decode timing would make the demo unreproducible.
 */
async function showTrim(fixed) {
    showStage('trim');
    const v = $('sl-trim-video');
    v.src = S.videoUrl;
    await new Promise(res => { v.onloadedmetadata = res; });
    const dur = v.duration;
    S.trim.duration = dur;
    const want = Math.min(6, dur);
    if (fixed) {
        S.trim.start = Math.max(0, Math.min(fixed.startS, Math.max(0, dur - 1)));
        S.trim.end = Math.min(dur, Math.max(S.trim.start + 1, fixed.endS));
    } else {
        /* Start on the middle, then move it once the filmstrip has been built —
           the thumbnails are decoded anyway, and the motion between them is a
           usable proxy for where the running is. */
        S.trim.start = Math.max(0, (dur - want) / 2);
        S.trim.end = S.trim.start + want;
    }
    setTrimInputs(dur);
    onTrim();
    const motion = await buildFilmstrip(v, dur);
    if (!fixed) proposeWindow(motion, dur, want);
}

function onTrim() {
    const dur = S.trim.duration || 1;
    let a = Number($('sl-trim-start').value) / 100 * dur;
    let b = Number($('sl-trim-end').value) / 100 * dur;
    if (b - a < 1) { b = Math.min(dur, a + 1); $('sl-trim-end').value = String(Math.round(b / dur * 100)); }
    S.trim.start = a; S.trim.end = b;
    $('sl-trim-readout').textContent = `${a.toFixed(2)} s to ${b.toFixed(2)} s · ${(b - a).toFixed(2)} s selected`;
    const v = $('sl-trim-video');
    if (v.readyState >= 1) v.currentTime = a;
}

function setTrimInputs(dur) {
    $('sl-trim-start').value = String(Math.round(S.trim.start / dur * 100));
    $('sl-trim-end').value = String(Math.round(S.trim.end / dur * 100));
}

/**
 * Build the scrubber thumbnails, and measure how much the picture changes
 * between them on the way past.
 *
 * @returns {Promise<{t:number, energy:number}[]>}
 */
async function buildFilmstrip(video, dur) {
    const strip = $('sl-filmstrip');
    strip.innerHTML = '';
    const n = 14;
    const samples = [];
    let prev = null;
    for (let i = 0; i < n; i++) {
        const c = document.createElement('canvas');
        c.width = 120; c.height = 68;
        strip.appendChild(c);
        const t = (i + 0.5) / n * dur;
        video.currentTime = t;
        await new Promise(res => { video.onseeked = res; setTimeout(res, 320); });
        const ctx = c.getContext('2d', { willReadFrequently: true });
        try { ctx.drawImage(video, 0, 0, c.width, c.height); } catch { /* not ready */ }
        let energy = 0;
        try {
            const img = ctx.getImageData(0, 0, c.width, c.height).data;
            if (prev) {
                let sum = 0;
                /* luma difference, every 4th pixel — this is a proxy, not a
                   measurement, and it does not need to be exact */
                for (let k = 0; k < img.length; k += 16) {
                    const a1 = 0.299 * img[k] + 0.587 * img[k + 1] + 0.114 * img[k + 2];
                    const b1 = 0.299 * prev[k] + 0.587 * prev[k + 1] + 0.114 * prev[k + 2];
                    sum += Math.abs(a1 - b1);
                }
                energy = sum / (img.length / 16);
            }
            prev = img;
        } catch { /* a tainted canvas would throw; the proposal is optional */ }
        samples.push({ t, energy });
    }
    video.currentTime = S.trim.start;
    return samples;
}

/**
 * Move the analysis window to where the picture is moving most, if anywhere is.
 *
 * The choosing is in `src/ui/propose.js` and tested there; this is only the
 * part that touches the DOM.
 */
function proposeWindow(samples, dur, want) {
    const pick = bestMotionWindow(samples, dur, want);
    if (!pick) return;      /* nothing stood out; leave the middle alone */
    S.trim.start = pick.startS;
    S.trim.end = pick.endS;
    setTrimInputs(dur);
    onTrim();
    const note = $('sl-trim-readout');
    if (note) note.textContent += '  ·  proposed from where the clip moves most';
}

/* ============================================================
   Running the analysis
   ============================================================ */

function renderStages(active) {
    const ol = $('sl-stages');
    /* Rebuilt only when the active stage changes: this is called on every
       progress tick, and replacing eight nodes 700 times is work the model
       could have been doing instead. */
    if (ol.dataset.active === String(active)) return;
    ol.dataset.active = String(active);
    ol.innerHTML = '';
    let seen = false;
    for (const s of STAGES) {
        const li = el('li', '');
        const mark = el('span', 'sl-stage-mark');
        if (s.id === active) {
            li.className = 'active'; seen = true;
            mark.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i>';
        } else if (!seen) {
            li.className = 'done';
            mark.innerHTML = '<i class="fas fa-check"></i>';
        } else {
            mark.textContent = '·';
        }
        li.appendChild(mark);
        li.appendChild(el('span', 'sl-stage-label', s.label));
        ol.appendChild(li);
    }
}

async function startAnalysis() {
    if (!S.file || S.running) return;
    S.running = true; S.canceled = false;
    runStartedAt = performance.now();
    updateRunEnabled();
    showStage('run');
    $('sl-device-chip').classList.add('is-busy');
    $('sl-device-text').textContent = 'Analyzing on your device';
    const live = $('sl-live');
    const liveCtx = fitCanvas(live, live.clientWidth || 640, 360);
    const theme = themeFrom($('sl-viewport'));

    $('sl-cancel').onclick = () => { S.canceled = true; };

    try {
        const result = await analyzeFile(S.file, {
            heightM: heightCm() / 100,
            massKg: massKg(),
            surface: $('sl-surface').value,
            speedMs: speedMs(),
            view: $('sl-view').value,
            startS: S.trim.start,
            endS: S.trim.end,
            slowMotion: Number($('sl-clipspeed').value),
            thorough: $('sl-thorough').checked,
            preferGpu: $('sl-gpu').checked,
            useWorker: $('sl-worker').checked,
            cutoffHz: Number($('sl-cutoff').value),
            canceled: () => S.canceled,
            onAmbiguous: askWhichRunner,
            onProgress: (p) => {
                renderStages(p.stage);
                const frac = p.total ? p.done / p.total : 0;
                $('sl-progress-fill').style.width = `${Math.round(frac * 100)}%`;
                $('sl-progress-text').textContent = p.total > 1
                    ? `${p.label} — ${p.done} of ${p.total}`
                    : p.label;
                $('sl-progress-pct').textContent = `${Math.round(frac * 100)}%`;
                /* Throughput and a finish estimate, from what has actually
                   happened rather than a guess: a forty-second wait with no
                   sense of its own length is the thing people abandon. */
                if (p.total > 1 && p.done > 2) {
                    const elapsed = (performance.now() - runStartedAt) / 1000;
                    const rate = p.done / Math.max(0.001, elapsed);
                    const left = (p.total - p.done) / Math.max(0.001, rate);
                    $('sl-progress-rate').textContent = `${rate.toFixed(1)} frames/s`;
                    $('sl-progress-eta').textContent = left > 1
                        ? `about ${left < 60 ? `${Math.ceil(left)} s` : `${Math.ceil(left / 60)} min`} left`
                        : 'finishing';
                } else {
                    $('sl-progress-rate').textContent = '';
                    $('sl-progress-eta').textContent = '';
                }
            },
            onPreview: (p) => {
                const r = live.getBoundingClientRect();
                if (!r.width) return;
                const ctx = fitCanvas(live, r.width, r.height);
                drawDetectionHud(ctx, p, theme, r);
            }
        });

        if (S.canceled || result.canceled) { showStage('trim'); return; }
        if (!result.ok) { showError(result); return; }
        const demo = S.demoId ? DEMO_BY_ID[S.demoId] : null;
        await adoptResult(result, demo ? demo.label : S.file.name.replace(/\.[^.]+$/, ''));
    } catch (err) {
        showError({ code: 'decode-failed', message: String(err && err.message || err) });
    } finally {
        S.running = false;
        $('sl-device-chip').classList.remove('is-busy');
        $('sl-device-text').textContent = 'Processed on your device';
        updateRunEnabled();
    }
}

/* ---------- the detection heads-up display ----------
   What this replaces: a bare skeleton on a flat rectangle. The wait is forty
   seconds of the most interesting thing the app does — a model finding a body
   in every frame — and it was being shown as an empty box with a stick figure
   in it. This draws the ACQUISITION instead: the bracketed box the landmarks
   occupy, joints sized by the confidence the model actually reported, a sweep
   line, and a count of how many of the 25 landmarks are currently locked. All
   of it is real data; none of it is decoration pretending to be telemetry. */

const HUD = { sweep: 0, locked: 0, people: 1, index: 0, box: null };
let runStartedAt = 0;

function drawDetectionHud(ctx, p, theme, rect) {
    const W = rect.width, H = rect.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = theme.bg;
    ctx.fillRect(0, 0, W, H);

    /* a faint measurement grid, so the frame reads as an instrument */
    ctx.save();
    ctx.strokeStyle = theme.line;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 1;
    const gap = Math.max(28, Math.round(Math.min(W, H) / 14));
    ctx.beginPath();
    for (let x = gap; x < W; x += gap) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, H); }
    for (let y = gap; y < H; y += gap) { ctx.moveTo(0, y + 0.5); ctx.lineTo(W, y + 0.5); }
    ctx.stroke();
    ctx.restore();

    const box = contain(p.width, p.height, W, H);
    /* the frame the skeleton was found in, not a video playing beside it */
    if (p.draw) {
        ctx.save();
        ctx.translate(box.x, box.y);
        ctx.scale(box.w, box.h);
        try { p.draw(ctx); } catch { /* the skeleton still shows */ }
        ctx.restore();
    }
    const { xy, vis } = adaptPreview(p.landmarks, p.vis);

    /* the bounding box of what was found, with corner brackets */
    let x0 = 1, y0 = 1, x1 = 0, y1 = 0, seen = 0;
    for (let i = 0; i < CANONICAL.length; i++) {
        const vx = xy[i * 2], vy = xy[i * 2 + 1];
        if (!Number.isFinite(vx) || !Number.isFinite(vy)) continue;
        if (vis && !(vis[i] >= 0.5)) continue;
        x0 = Math.min(x0, vx); y0 = Math.min(y0, vy);
        x1 = Math.max(x1, vx); y1 = Math.max(y1, vy);
        seen++;
    }
    HUD.locked = seen;
    if (seen >= 4) {
        const bx = box.x + x0 * box.w - 10, by = box.y + y0 * box.h - 10;
        const bw = (x1 - x0) * box.w + 20, bh = (y1 - y0) * box.h + 20;
        HUD.box = { bx, by, bw, bh };
        const arm = Math.max(12, Math.min(bw, bh) * 0.18);
        ctx.strokeStyle = theme.accent;
        ctx.lineWidth = 2;
        ctx.globalAlpha = 0.9;
        for (const [cx, cy, sx, sy] of [[bx, by, 1, 1], [bx + bw, by, -1, 1], [bx, by + bh, 1, -1], [bx + bw, by + bh, -1, -1]]) {
            ctx.beginPath();
            ctx.moveTo(cx, cy + sy * arm); ctx.lineTo(cx, cy); ctx.lineTo(cx + sx * arm, cy);
            ctx.stroke();
        }
        ctx.globalAlpha = 0.18;
        ctx.setLineDash([4, 6]);
        ctx.lineWidth = 1;
        ctx.strokeRect(bx, by, bw, bh);
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
    }

    /* the skeleton itself, drawn by the same code the report uses */
    ctx.save();
    ctx.translate(box.x, box.y);
    drawOverlay(ctx, {
        xy, vis, w: box.w, h: box.h, theme,
        layers: { skeleton: true, angles: false, trails: false, events: false }
    });
    ctx.restore();

    /* joints, sized by the confidence the model reported for each one */
    if (vis) {
        for (let i = 0; i < CANONICAL.length; i++) {
            const v = vis[i];
            if (!(v > 0.2)) continue;
            const jx = box.x + xy[i * 2] * box.w, jy = box.y + xy[i * 2 + 1] * box.h;
            if (!Number.isFinite(jx) || !Number.isFinite(jy)) continue;
            ctx.beginPath();
            ctx.arc(jx, jy, 1.5 + v * 2.5, 0, Math.PI * 2);
            ctx.fillStyle = theme.accent;
            ctx.globalAlpha = 0.25 + v * 0.6;
            ctx.fill();
        }
        ctx.globalAlpha = 1;
    }

    /* the sweep: a line traveling down the acquisition box, so the panel is
       visibly alive even on a frame where nothing moved */
    HUD.sweep = (HUD.sweep + 0.012) % 1;
    const sy = box.y + HUD.sweep * box.h;
    const grad = ctx.createLinearGradient(0, sy - 26, 0, sy + 26);
    grad.addColorStop(0, 'rgba(34,211,209,0)');
    grad.addColorStop(0.5, 'rgba(34,211,209,0.30)');
    grad.addColorStop(1, 'rgba(34,211,209,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(box.x, sy - 26, box.w, 52);
    ctx.strokeStyle = 'rgba(34,211,209,0.65)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(box.x, sy); ctx.lineTo(box.x + box.w, sy); ctx.stroke();

    /* readouts */
    ctx.font = '600 11px Archivo, system-ui, sans-serif';
    ctx.textBaseline = 'top';
    const chips = [
        `FRAME ${String(p.index).padStart(4, '0')}`,
        `LANDMARKS ${seen}/${CANONICAL.length}`,
        p.people > 1 ? `${p.people} PEOPLE` : p.people ? 'SUBJECT LOCKED' : 'SEARCHING'
    ];
    let cx = box.x + 8;
    for (const t of chips) {
        const tw = ctx.measureText(t).width + 14;
        ctx.fillStyle = 'rgba(8,14,26,0.82)';
        ctx.fillRect(cx, box.y + 8, tw, 20);
        ctx.strokeStyle = theme.line; ctx.lineWidth = 1;
        ctx.strokeRect(cx + 0.5, box.y + 8.5, tw - 1, 19);
        /* the chip is dark in both themes, so its text is light in both */
        ctx.fillStyle = t.includes('PEOPLE') ? '#ffc46b' : '#7fe8e3';
        ctx.fillText(t, cx + 7, box.y + 13);
        cx += tw + 6;
    }
}

/**
 * Ask which of several people in frame is the runner.
 *
 * The specification is blunt about why this exists: silently guessing wrong
 * produces a report that looks entirely normal and describes somebody else.
 * But it is asked HERE, mid-run, rather than by failing and making the user
 * start again — pose estimation over every frame is the expensive part and it
 * is already done by the time the ambiguity is known.
 *
 * @param {{candidates:Array, frameIndex:number, timeS:number}} ask
 * @returns {Promise<number|null>} the chosen track id, or null to cancel
 */
async function askWhichRunner(ask) {
    const canvas = $('sl-live');
    const prompt = $('sl-choose');
    const panel = $('sl-progress-panel');
    const cands = (ask.candidates || []).filter(c => c && c.box);
    if (!cands.length) return null;

    /* the frame to choose on, drawn from the source video where there is one */
    let frame = null;
    if (S.videoUrl) {
        try {
            const v = document.createElement('video');
            v.src = S.videoUrl;
            v.muted = true;
            await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = rej; });
            v.currentTime = ask.timeS;
            await new Promise(res => { v.onseeked = res; setTimeout(res, 600); });
            frame = v;
        } catch { frame = null; }
    }

    prompt.hidden = false;
    panel.hidden = true;
    $('sl-choose-text').textContent =
        `${cands.length} people are in frame for much of this clip. Choose the runner you want analyzed.`;
    canvas.classList.add('sl-live-pick');

    /* Choosing needs a bigger picture than watching a progress bar does. The
       live canvas is pinned to 360px for the run, which on a desktop viewport
       leaves a candidate about 80px wide to hit, and far less on a phone. */
    const priorHeight = canvas.style.height;
    canvas.style.height = 'min(64vh, 620px)';

    const theme = themeFrom($('sl-viewport'));
    let boxes = [];

    const paint = (hoverId) => {
        const r = canvas.getBoundingClientRect();
        const ctx = fitCanvas(canvas, r.width, r.height);
        ctx.clearRect(0, 0, r.width, r.height);
        ctx.fillStyle = theme.bg;
        ctx.fillRect(0, 0, r.width, r.height);
        const sw = frame && frame.videoWidth ? frame.videoWidth : 16;
        const sh = frame && frame.videoHeight ? frame.videoHeight : 9;
        const box = contain(sw, sh, r.width, r.height);
        if (frame) {
            try { ctx.drawImage(frame, box.x, box.y, box.w, box.h); } catch { /* not ready */ }
        }
        boxes = cands.map((c, i) => {
            const x = box.x + c.box.x0 * box.w;
            const y = box.y + c.box.y0 * box.h;
            const w = (c.box.x1 - c.box.x0) * box.w;
            const h = (c.box.y1 - c.box.y0) * box.h;
            const on = hoverId === c.id;
            ctx.lineWidth = on ? 3 : 2;
            ctx.strokeStyle = on ? theme.accent : theme.ink2;
            ctx.setLineDash(on ? [] : [7, 5]);
            ctx.strokeRect(x, y, w, h);
            ctx.setLineDash([]);
            if (on) {
                ctx.fillStyle = 'rgba(34,211,209,0.16)';
                ctx.fillRect(x, y, w, h);
            }
            const label = `${i + 1}  ·  in frame ${(c.coverage * 100).toFixed(0)}%`;
            ctx.font = '600 12px Archivo, system-ui, sans-serif';
            const tw = ctx.measureText(label).width + 14;
            ctx.fillStyle = 'rgba(8,14,26,0.9)';
            ctx.fillRect(x, Math.max(0, y - 22), tw, 20);
            ctx.strokeStyle = on ? theme.accent : theme.line;
            ctx.lineWidth = 1;
            ctx.strokeRect(x, Math.max(0, y - 22), tw, 20);
            ctx.fillStyle = theme.ink;
            ctx.textBaseline = 'middle';
            ctx.fillText(label, x + 7, Math.max(0, y - 22) + 10);
            return { id: c.id, x, y, w, h };
        });
    };

    paint(null);

    return new Promise((resolve) => {
        const hit = (ev) => {
            const r = canvas.getBoundingClientRect();
            const mx = ev.clientX - r.left, my = ev.clientY - r.top;
            /* the smallest box containing the point, so a person standing in
               front of a larger one is still selectable */
            let best = null;
            for (const b of boxes) {
                if (mx < b.x || mx > b.x + b.w || my < b.y || my > b.y + b.h) continue;
                if (!best || b.w * b.h < best.w * best.h) best = b;
            }
            return best;
        };
        const onMove = (ev) => { const b = hit(ev); paint(b ? b.id : null); };

        /* One real button per candidate, beside the prompt.
           The picture is the good way to choose and the only way that was
           offered, which left the choice unreachable by keyboard and invisible
           to a screen reader — and it is not an optional step that can be
           skipped, it is a gate the analysis stops at. The buttons carry the
           same numbers the boxes are labeled with, and focusing one highlights
           its box, so the two readings of the same choice stay tied together. */
        const picks = $('sl-choose-picks');
        picks.innerHTML = '';
        const buttons = cands.map((c, i) => {
            const b = el('button', 'sl-btn sl-choose-pick', `Runner ${i + 1}`);
            b.type = 'button';
            b.setAttribute('aria-label', `Analyze runner ${i + 1}, in frame for ${(c.coverage * 100).toFixed(0)}% of the clip`);
            b.addEventListener('click', () => finish(c.id));
            b.addEventListener('focus', () => paint(c.id));
            b.addEventListener('mouseenter', () => paint(c.id));
            b.addEventListener('blur', () => paint(null));
            picks.appendChild(b);
            return b;
        });

        const finish = (id) => {
            canvas.removeEventListener('click', onClick);
            canvas.removeEventListener('mousemove', onMove);
            $('sl-choose-cancel').removeEventListener('click', onCancel);
            canvas.classList.remove('sl-live-pick');
            canvas.style.height = priorHeight;
            picks.innerHTML = '';
            prompt.hidden = true;
            panel.hidden = false;
            resolve(id);
        };
        const onClick = (ev) => { const b = hit(ev); if (b) finish(b.id); };
        const onCancel = () => { S.canceled = true; finish(null); };
        canvas.addEventListener('click', onClick);
        canvas.addEventListener('mousemove', onMove);
        $('sl-choose-cancel').addEventListener('click', onCancel);
        /* Move focus into the choice, or a keyboard user has to find it. */
        if (buttons[0]) buttons[0].focus();
    });
}

/**
 * Raw backend landmarks to the canonical 25, via the ENGINE's adapter.
 *
 * This used to be a second, hand-written copy of the mapping table, and it was
 * already out of step: it knew 17 of the 25 canonical landmarks and silently
 * produced nothing for the ears, eyes, hands and outer feet, which the engine
 * builds as centroids of several raw points. So the live preview drew a
 * poorer skeleton than the report, and the heads-up count of locked landmarks
 * was against a denominator eight of which could never be filled. One mapping,
 * in one place, is the only way those two stay in agreement.
 */
function adaptPreview(rawXY, rawVis) {
    const xy = new Float64Array(CANONICAL.length * 2);
    const vis = new Float64Array(CANONICAL.length);
    if (!rawXY) { xy.fill(NaN); return { xy, vis }; }
    const v = rawVis || new Float64Array(rawXY.length / 2).fill(1);
    try {
        adaptFrame(rawXY, v, 'mediapipe-blazepose', xy, vis);
    } catch {
        xy.fill(NaN);
    }
    return { xy, vis };
}

/** Dispatch to whichever demo the picker has selected. */
async function runDemo(id) {
    if (S.running) return;
    const demo = DEMO_BY_ID[id] || DEMOS[0];
    return demo.kind === 'video' ? runVideoDemo(demo) : runSyntheticDemo(demo);
}

async function runSyntheticDemo(demo) {
    S.running = true;
    S.demoId = demo.id;
    updateRunEnabled();
    showStage('run');
    renderStages('metrics');
    $('sl-progress-fill').style.width = '100%';
    $('sl-progress-text').textContent = 'Building a synthetic runner';

    const h = heightCm() / 100 || 1.75;
    /* `physical`: the center of mass follows real dynamics and the pelvis is
       solved to match (D52), so the mechanics tab is marked against a body
       that obeys the physics it is measuring, not one whose limbs move the
       center of mass through mid-air. */
    const g = synthGait({
        heightM: h, fps: demo.fps, durationS: demo.durationS, seed: Date.now() & 0xffff,
        noiseFrac: 0.008, dropout: 0.01, asymmetry: 0.05, physical: true
    });
    await new Promise(r => setTimeout(r, 120));
    const result = await runEngine(g.series, {
        heightM: h, massKg: massKg(), surface: 'treadmill', speedMs: g.params.speedMs,
        backend: 'synthetic', cutoffHz: Number($('sl-cutoff').value)
    });
    result.series ||= g.series;
    result.synthetic = g.truth;
    S.running = false;
    updateRunEnabled();
    if (!result.ok) { showError(result); return; }
    await adoptResult(result, 'Synthetic demo', true);
}

/**
 * Run a real clip that ships with the app.
 *
 * This takes the ORDINARY path — fetch it, hand it to `acceptFile`, let the
 * pre-flight checks run, let pose estimation run frame by frame in front of
 * the visitor. Short-circuiting to a stored result would have been faster and
 * would have demonstrated nothing: the point of a filmed demo is that the
 * decode, the rotation, the tracking and the refusals are all real, and on
 * this clip several of them fire.
 */
async function runVideoDemo(demo) {
    S.running = true;
    updateRunEnabled();
    showStage('run');
    renderStages('decode');
    $('sl-progress-fill').style.width = '0%';
    $('sl-progress-text').textContent = `Fetching ${demo.filename} — ${fmtBytes(demo.bytes)}`;

    let file;
    try {
        const res = await fetch(new URL(demo.src, import.meta.url), { cache: 'force-cache' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        file = new File([blob], demo.filename, { type: blob.type || 'video/mp4' });
    } catch (err) {
        S.running = false;
        updateRunEnabled();
        showError({
            code: 'decode-failed',
            message: `The demo clip could not be fetched (${err && err.message || err}). It is ${fmtBytes(demo.bytes)} `
                + 'and has to be downloaded once before it can be analyzed here. The synthetic demo needs no download and works offline.'
        });
        return;
    }

    /* Hand the running flag back before acceptFile: it clears the stage and
       startAnalysis refuses to begin while something else is running. */
    S.running = false;
    await acceptFile(file, { demo });
    if (!S.file) return;    /* rejected by acceptFile, which has already said so */
    await startAnalysis();
}

async function adoptResult(result, name, synthetic) {
    S.result = result;
    S.demo = !!synthetic;
    $('sl-name').value = name || 'Untitled analysis';
    renderResult(result);
    showStage('player');
    /* On a phone the clean overlay is what reads at that size. */
    if (window.matchMedia('(max-width: 720px)').matches) {
        const pre = $('sl-overlay-preset');
        if (pre) { pre.value = 'clean'; applyOverlayPreset('clean'); }
    }
    setupPlayer(result, synthetic);

    const record = {
        id: store.uuid(),
        profileId: S.profileId || null,
        createdAt: Date.now(),
        label: $('sl-name').value,
        synthetic: !!synthetic,
        engine: result.engine,
        capture: result.capture,
        scale: result.scale,
        strideCount: result.strideCount,
        metrics: stripMetrics(result.metrics),
        movementSamples: result.movementSamples || [],
        scores: { dimensions: result.scores.dimensions, worstAsymmetry: result.scores.worstAsymmetry },
        findings: result.findings,
        warnings: result.warnings,
        /* small, plain objects: the model's fit summary and the efficiency
           report, so a reopened analysis still has its Mechanics tab */
        model: result.model || null,
        efficiency: result.efficiency || null,
        keypoints: result.series
            ? { names: result.series.names, n: result.series.n, width: result.series.width, height: result.series.height, t: result.series.t, xy: result.series.xy, vis: result.series.vis,
                ...(result.series.guessed && { guessed: result.series.guessed }) }
            : null,
        events: {
            strikes: result.events.strikes.map(e => ({ t: e.t, side: e.side, spreadMs: e.spreadMs })),
            toeoffs: result.events.toeoffs.map(e => ({ t: e.t, side: e.side, spreadMs: e.spreadMs }))
        }
    };
    S.recordId = record.id;
    try {
        await store.saveAnalysis(record, $('sl-keepvideo').checked && S.file ? S.file : null);
        await store.requestPersistence();
        await refreshHistory();
        refreshStorage();
    } catch {
        toast('The analysis is shown but could not be saved locally. Storage may be full or blocked.');
    }
}

/**
 * Reopen a stored analysis in the player.
 *
 * This existed nowhere, and its absence made two other things pointless. The
 * "Keep the video with this analysis" checkbox wrote the clip into IndexedDB —
 * tens of megabytes, five retained — and `store.getVideo` was then called from
 * nowhere in the app: the video was write-only, costing the user quota in an
 * app that warns them about quota, and buying nothing. Stored analyses could
 * only be compared or deleted, never looked at again.
 *
 * What comes back is honest about being less than a fresh run: the record
 * keeps the metrics, scores, findings, warnings, events and keypoints, but not
 * the engine's internal per-frame series, so the gait-cycle curves and the
 * richer overlay layers are unavailable and say so rather than being redrawn
 * from nothing.
 */
async function openStoredAnalysis(a) {
    if (S.running) return;
    const result = {
        ok: true,
        engine: a.engine, capture: a.capture, scale: a.scale,
        strideCount: a.strideCount, metrics: a.metrics,
        movementSamples: a.movementSamples || [],
        scores: a.scores, findings: a.findings || [], warnings: (a.warnings || []).slice(),
        model: a.model || null, efficiency: a.efficiency || null,
        events: a.events, series: a.keypoints || null
    };
    /* A stored record keeps only the dimension scores — `stripMetrics` drops
       `scores.perMetric`, which the metric grid reads for every card's status
       glyph. Scoring is a pure function of the measurements and the speed
       band, so recompute it rather than storing it twice; the dimensions that
       come back are the same ones that were stored. */
    try {
        const rescored = scoreAnalysis(a.metrics, { speedMs: a.capture.speedMs, sex: null });
        result.scores = { ...rescored, ...a.scores, perMetric: rescored.perMetric };
    } catch {
        result.scores = { ...a.scores, perMetric: {} };
    }
    if (!result.series) {
        toast('That analysis was stored without keypoints, so there is nothing to replay.');
        return;
    }
    result.warnings.unshift({
        code: 'reopened',
        message: 'Reopened from this browser\'s storage. The measurements are exactly as they were computed; '
            + 'the gait-cycle curves and the per-frame overlay detail are not stored with an analysis and are not shown.'
    });

    if (S.videoUrl) { URL.revokeObjectURL(S.videoUrl); S.videoUrl = null; }
    S.file = null;
    let stored = null;
    try { stored = await store.getVideo(a.id); } catch { /* none kept */ }
    if (stored && stored.blob) S.videoUrl = URL.createObjectURL(stored.blob);

    S.result = result;
    S.demo = false;
    S.demoId = null;
    S.recordId = a.id;
    $('sl-name').value = a.label || 'Untitled analysis';
    $('sl-filecard').hidden = true;
    $('sl-drop').hidden = false;
    renderResult(result);
    showStage('player');
    setupPlayer(result, !S.videoUrl);
    selectPane('scores');
    toast(S.videoUrl ? 'Reopened with the video that was kept with it.' : 'Reopened. No video was kept with this one.');
}

function stripMetrics(metrics) {
    const out = {};
    for (const id of Object.keys(metrics)) {
        const m = metrics[id];
        out[id] = {
            id, label: m.label, unit: m.unit, view: m.view, sided: m.sided,
            dimension: m.dimension, decimals: m.decimals,
            sides: m.sides, combined: m.combined,
            asymmetryIndex: m.asymmetryIndex, confidence: m.confidence
        };
    }
    return out;
}

function showStage(which) {
    if (which !== 'player') stopPlayer();
    window.Workbench?.sheet(''); // on phones the drawer would cover the new stage
    for (const id of ['empty', 'camera', 'trim', 'run', 'player', 'error']) {
        $(`sl-stage-${id}`).hidden = id !== which;
    }
}

function showError(result) {
    const copy = errorFor(result.code, result.message);
    $('sl-error-title').textContent = copy.title;
    $('sl-error-body').textContent = result.message || copy.body;
    const actions = $('sl-error-actions');
    actions.innerHTML = '';
    if (result.code === 'multiple-people') {
        /* Reached only when no chooser was supplied — the interactive path asks
           during the run instead, with the tracks already in hand. */
        actions.appendChild(el('p', 'sl-empty-note',
            'Record a clip with one runner in frame, or run it again and pick the runner when asked.'));
    }
    const again = el('button', 'sl-btn', 'Choose another clip');
    again.onclick = () => { clearFile(); };
    actions.appendChild(again);
    showStage('error');
}

/* ============================================================
   Result rendering
   ============================================================ */

/**
 * Draw a chart canvas, on the next animation frame or right now.
 *
 * Deferring is the normal case and it is a batching choice, not a requirement:
 * `setup()` in charts.js reads `getBoundingClientRect()`, which flushes layout
 * on its own, so a canvas can be drawn the instant it is in the document. What
 * the frame buys is doing that once for forty cards instead of forty times.
 *
 * Printing cannot afford the deferral. `beforeprint` runs synchronously and the
 * browser lays the page out for paper as soon as the handler returns, so a
 * repaint parked on an animation frame is a race — one this happened to win in
 * Chrome and Firefox and had no promise of winning anywhere else. During print
 * the draws run inline instead, and the outcome stops depending on scheduling.
 */
let chartsDrawSync = false;
const chartPaints = new Map();
let chartPaintPending = false;
function scheduleChart(canvas, fn) {
    /* Not pruned here: a card is often built before it joins the page, and
       pruning dropped it from every later repaint. repaintCharts() prunes. */
    chartPaints.set(canvas, fn);
    if (chartsDrawSync) { fn(); return; }
    requestAnimationFrame(() => { if (canvas.isConnected) fn(); });
}
function repaintCharts() {
    if (chartPaintPending) return;
    chartPaintPending = true;
    requestAnimationFrame(() => {
        chartPaintPending = false;
        for (const [canvas, paint] of chartPaints) {
            if (!canvas.isConnected) chartPaints.delete(canvas);
            else if (canvas.getBoundingClientRect().width > 0) paint();
        }
    });
}

function renderResult(r) {
    $('sl-rail-empty').hidden = true;
    $('sl-rail-content').hidden = false;
    renderDimensions(r);
    renderKey(r);
    renderFacts(r);
    renderFindings(r);
    renderMechanics(r);
    renderMetricGrid(r);
    renderCycles(r);
    renderStrides(r);
}

function renderDimensions(r) {
    const host = $('sl-dimensions');
    host.innerHTML = '';
    for (const d of DIMENSIONS) {
        const dim = r.scores.dimensions[d.id];
        if (!dim) continue;
        const wrap = el('div', 'sl-dim');
        const head = el('div', 'sl-dim-head');
        head.appendChild(el('span', 'sl-dim-name', dim.label));
        head.appendChild(el('span', 'sl-dim-score', dim.score == null ? 'not scored' : `${Math.round(dim.score * 100)} / 100`));
        wrap.appendChild(head);
        const c = document.createElement('canvas');
        wrap.appendChild(c);
        if (dim.contributors && dim.contributors.length) {
            const det = document.createElement('details');
            det.appendChild(el('summary', '', `${dim.contributors.length} measurement${dim.contributors.length === 1 ? '' : 's'} behind this`));
            const ul = el('ul', 'sl-dim-list');
            for (const c2 of dim.contributors) {
                const li = document.createElement('li');
                li.appendChild(el('span', '', c2.label));
                li.appendChild(el('span', '', c2.value != null
                    ? `${fmt(c2.value, 1)}%`
                    : `${Math.round(c2.score * 100)} · ${c2.strength}`));
                ul.appendChild(li);
            }
            det.appendChild(ul);
            wrap.appendChild(det);
        }
        if (dim.note) wrap.appendChild(el('div', 'sl-rail-note', dim.note));
        host.appendChild(wrap);
        scheduleChart(c, () => drawScoreBar(c, dim.score));
    }
}

/* Ordered by how much the evidence supports them, not by how familiar they
   are: center-of-mass oscillation and the two stiffness terms are the only
   variables here with a significant pooled association with running economy. */
const KEY_METRICS = ['comVerticalOscillation', 'cadence', 'verticalStiffness', 'legStiffness',
    'totalMechanicalWork', 'gct', 'stepLength', 'overstride', 'footStrikeAngle', 'pelvicDrop'];

function renderKey(r) {
    const host = $('sl-key');
    host.innerHTML = '';
    host.className = 'sl-key';
    for (const id of KEY_METRICS) {
        const m = r.metrics[id];
        if (!m || m.confidence === 'unavailable') continue;
        const row = el('button', 'sl-keyrow');
        row.type = 'button';
        const slot = m.sided ? m.sides.L : m.combined;
        const conv = convert(slot.value, m.unit, S.units);
        row.appendChild(el('span', 'sl-keyrow-label', m.label));
        const val = el('span', 'sl-keyrow-value');
        val.textContent = m.sided
            ? `${fmt(conv.value, m.decimals)} / ${fmt(convert(m.sides.R.value, m.unit, S.units).value, m.decimals)}`
            : fmt(conv.value, m.decimals);
        val.appendChild(el('span', 'sl-unit', ` ${fmtUnit(conv.unit)}`));
        row.appendChild(val);
        const sub = el('span', 'sl-keyrow-sub');
        sub.appendChild(el('span', '', m.sided ? 'left / right' : 'both sides'));
        if (slot.ci95 != null) sub.appendChild(el('span', '', `± ${fmt(convert(slot.ci95, m.unit, S.units).value, m.decimals)}`));
        sub.appendChild(el('span', '', CONFIDENCE_COPY[slot.confidence].label.toLowerCase()));
        row.appendChild(sub);
        row.setAttribute('aria-label', announce(m, m.sided ? 'L' : null));
        row.onclick = () => openSheet(id, r);
        host.appendChild(row);
    }
}

function renderFacts(r) {
    const host = $('sl-facts');
    host.innerHTML = '';
    const add = (k, v) => {
        const d = document.createElement('div');
        d.appendChild(el('dt', '', k));
        d.appendChild(el('dd', '', v));
        host.appendChild(d);
    };
    add('View', r.capture.view + (
        r.capture.viewOverridden ? ' (you chose this)'
            : r.capture.viewAuto === 'oblique' ? ' (camera looks oblique)'
                : ''));
    if (Number.isFinite(r.capture.travelLegs)) {
        add('Travel in frame', `${r.capture.travelLegs.toFixed(1)} leg lengths`);
    }
    add('Frame rate', `${r.capture.fps.toFixed(1)} fps`);
    add('Frames', String(r.capture.frameCount));
    add('Strides used', `${r.strideCount.L} L / ${r.strideCount.R} R`);
    add('Scale', `${r.scale.confidence} · ±${(r.scale.scatter * 100).toFixed(1)}%`);
    if (r.capture.speedMs) add(r.capture.speedEstimated ? 'Speed (estimated)' : 'Speed', `${r.capture.speedMs.toFixed(2)} m/s · ${paceFromSpeed(r.capture.speedMs)}`);
    add('Backend', r.engine.backend + (r.engine.delegate ? ` · ${r.engine.delegate}` : ''));
    add('Model', r.engine.modelVariant || '—');
    add('Stage-2 model', r.engine.stage2);
    add('Engine', `v${r.engine.version}`);
}

function renderFindings(r) {
    const host = $('sl-pane-findings');
    host.innerHTML = '';

    /* demo context: one line, details on demand */
    if (S.demo && r.synthetic) {
        const t = r.synthetic;
        const line = el('div', 'sl-noteline');
        line.appendChild(el('i', 'fas fa-vial'));
        line.appendChild(el('span', '', `Synthetic runner — true values: ${t.cadenceSpm} spm, contact ${t.gctMs.L.toFixed(0)}/${t.gctMs.R.toFixed(0)} ms, lean ${t.trunkLeanDeg}°, strike ${t.strikeAngleDeg}°.`));
        line.appendChild(tip('Generated from a physical model, so the true answers are known. Any difference from them is the engine\'s error, not a person\'s form.'));
        host.appendChild(line);
    }
    const filmed = S.demoId ? DEMO_BY_ID[S.demoId] : null;
    if (filmed && filmed.kind === 'video' && !r.synthetic) {
        const line = el('div', 'sl-noteline');
        line.appendChild(el('i', 'fas fa-vial'));
        line.appendChild(el('span', '', `Filmed demo — ${filmed.fps.toFixed(0)} fps phone clip, feet partly hidden by the treadmill.`));
        line.appendChild(tip([
            `${filmed.display.width}×${filmed.display.height}, ${filmed.durationS.toFixed(1)} s, from the side of a treadmill whose post and rail cross the legs.`,
            `Supplied, not measured: height ${filmed.stated.heightM.toFixed(2)} m, mass ${filmed.stated.massKg} kg. The belt speed was not known and is estimated.`,
            'Where a foot is hidden it is placed from the strides that showed it. Those joints are drawn faint, and what depends on them is marked low confidence.'
        ]));
        host.appendChild(line);
    }

    /* capture warnings: counted, expandable */
    const warns = r.warnings || [];
    if (warns.length) {
        const det = el('details', 'sl-notes');
        const sum = el('summary', '');
        sum.appendChild(el('i', 'fas fa-exclamation-triangle'));
        sum.appendChild(document.createTextNode(` ${warns.length} capture note${warns.length === 1 ? '' : 's'}`));
        det.appendChild(sum);
        const ul = el('ul', '');
        for (const w of warns) ul.appendChild(el('li', '', w.message));
        det.appendChild(ul);
        host.appendChild(det);
    }

    if (!r.findings.length) {
        host.appendChild(el('p', 'sl-empty-note', 'Nothing measured with confidence fell outside its reference range.'));
        return;
    }

    for (const f of r.findings) {
        const card = el('div', 'sl-finding');
        const head = el('div', 'sl-finding-head');
        head.appendChild(el('h4', '', f.finding));
        const why = [f.mechanism];
        const refNames = f.references.map(id => REFERENCE_BY_ID[id]).filter(Boolean)
            .map(ref => `${ref.authors.split(',')[0]}${ref.year ? ` ${ref.year}` : ''}`);
        if (refNames.length) why.push(`Sources: ${refNames.join('; ')}.`);
        head.appendChild(tip(why, 'Why this matters'));
        card.appendChild(head);
        card.appendChild(el('p', 'sl-evidence', f.evidence));
        if (f.modeled) card.appendChild(el('p', 'sl-modeled', f.modeled));
        const cue = el('p', 'sl-cue');
        cue.appendChild(el('strong', '', 'Try: '));
        cue.appendChild(document.createTextNode(f.cue));
        card.appendChild(cue);
        const list = el('div', 'sl-ex-list');
        for (const id of f.exercises) {
            const ex = EXERCISE_BY_ID[id];
            if (!ex) continue;
            const b = el('button', 'sl-ex', ex.name);
            b.title = ex.dosage;
            b.onclick = () => openExercise(ex);
            list.appendChild(b);
        }
        card.appendChild(list);
        host.appendChild(card);
    }

    if (r.findingsSuppressed > 0) {
        const p = el('p', 'sl-empty-note', `+${r.findingsSuppressed} more not shown `);
        p.appendChild(tip('Capped at three on purpose: a long list of faults is not actionable.'));
        host.appendChild(p);
    }
}

const GROUPS = [
    { id: 'timing', label: 'Timing and rhythm' },
    { id: 'spatial', label: 'Stride and displacement' },
    { id: 'contact', label: 'Impact and foot contact' },
    { id: 'posture', label: 'Posture and alignment' },
    { id: 'mechanics', label: 'Movement model — segment kinematics and mechanical work' }
];

/**
 * The mechanics tab: the rigid-body model, where the mechanical work goes, the
 * cadence sweep and the levers, ranked by evidence. Every chart carries a table.
 */
function renderMechanics(r) {
    const host = $('sl-pane-mechanics');
    if (!host) return;
    host.innerHTML = '';
    const e = r.efficiency;
    if (!e || !e.available) {
        host.appendChild(el('p', 'sl-empty-note', e && e.reason ? e.reason : 'Re-run this analysis to see the mechanics.'));
        return;
    }

    /* the model, as a row of chips */
    const mdl = r.model || {};
    const chips = el('div', 'sl-mech-chips');
    const chip = (label, value) => {
        const c = el('span', 'sl-mech-chip');
        c.appendChild(el('span', '', label));
        c.appendChild(el('strong', '', value));
        chips.appendChild(c);
    };
    chip('Model', `${mdl.dof || 14} DOF`);
    if (Number.isFinite(mdl.measured)) chip('Measured', `${mdl.measured} of ${mdl.dof}`);
    if (Number.isFinite(mdl.residualPct)) chip('Fit', `${mdl.residualPct.toFixed(2)}%`);
    const seg = mdl.segmentLengthsM || {};
    if (seg.thighL && seg.shankL) chip('Thigh/shank', `${(seg.thighL * 100).toFixed(0)}/${(seg.shankL * 100).toFixed(0)} cm`);
    if (mdl.camera?.applied) chip('Camera', `corrected ${Math.abs(mdl.camera.slantDeg).toFixed(0)}°`);
    chips.appendChild(tip([
        'A 26-degree-of-freedom skeleton is fitted to the whole clip at once, with segment lengths held constant: trunk, head, thighs, shanks, feet and arms, plus pelvis and shoulder turn and list, toe bend, wrists, and arms that reach out of the plane.',
        'Measured = how many of the 26 this clip really shows. The rest are held near neutral and not reported.',
        'Fit = median distance between model and landmarks, as % of leg length. Above 1.5% the model-based values are downgraded.',
        'Camera = how far the plane of travel was slanted in the picture. Corrected when the legs keep a steadier length after it.'
    ], 'About the model'));
    host.appendChild(chips);

    if ((e.missing || []).length) {
        const line = el('div', 'sl-noteline');
        line.appendChild(el('i', 'fas fa-info-circle'));
        line.appendChild(el('span', '', e.missing[0].charAt(0).toUpperCase() + e.missing[0].slice(1) + '.'));
        host.appendChild(line);
    }

    const grid = el('div', 'sl-charts');
    const cardHead = (title, tipText) => {
        const h = el('div', 'sl-chart-head');
        h.appendChild(el('h4', '', title));
        if (tipText) h.appendChild(tip(tipText));
        return h;
    };

    if (e.work) {
        const w = e.work;
        const card = el('div', 'sl-chart');
        const why = ['Mechanical work per kilogram per meter, from segment energies: bounce and braking move the center of mass; limb work moves segments relative to it.',
            'Mechanical, not metabolic cost.'];
        if (e.minetti && Number.isFinite(e.minetti.predicted)) why.push(`Cross-check: Minetti's equation predicts ${e.minetti.predicted.toFixed(2)} J/kg/m of limb work from timing alone${e.minetti.ratio != null ? ` (measured ${e.minetti.ratio.toFixed(2)}×)` : ''}.`);
        card.appendChild(cardHead('Mechanical work', why));
        card.appendChild(el('p', 'sl-chart-kpi', `${fmt(w.total, 2)} J/kg/m` + (e.speedMs ? ` · ${fmt(w.total * e.speedMs, 1)} W/kg` : '')));
        const key = { 'Bounce': 'vertical', 'Braking': 'forward', 'Legs': 'legs', 'Arms': 'arms', 'Trunk/head': 'hat' };
        const parts = [
            { label: 'Bounce', value: w.vertical, kind: 'external' },
            { label: 'Braking', value: w.forward, kind: 'external' },
            { label: 'Legs', value: w.internal.legs, kind: 'internal' },
            { label: 'Arms', value: w.internal.arms, kind: 'internal' },
            { label: 'Trunk/head', value: w.internal.hat, kind: 'internal' }
        ].filter(p => Number.isFinite(p.value)).sort((a, b) => b.value - a.value);
        for (const p of parts) {
            const share = w.shares ? w.shares[key[p.label]] : null;
            p.text = Number.isFinite(share) ? `${share.toFixed(0)}%` : p.value.toFixed(2);
        }
        const c = document.createElement('canvas');
        c.className = 'sl-workbars';
        c.style.height = `${Math.max(90, parts.length * 24)}px`;
        card.appendChild(c);
        const det = document.createElement('details');
        det.appendChild(el('summary', '', 'Table'));
        const t = el('table', 'sl-datatable');
        const head = document.createElement('tr');
        for (const hcell of ['', 'J/kg/m', 'share']) head.appendChild(el('th', '', hcell));
        t.appendChild(head);
        for (const p of parts) {
            const tr = document.createElement('tr');
            for (const v of [p.label, p.value.toFixed(3), p.text]) tr.appendChild(el('td', '', v));
            t.appendChild(tr);
        }
        det.appendChild(t);
        card.appendChild(det);
        grid.appendChild(card);
        scheduleChart(c, () => drawWorkBars(c, parts));
    }

    if (e.sweep) {
        const sw = e.sweep;
        const card = el('div', 'sl-chart');
        card.appendChild(cardHead('Step rate vs. cost', [
            'Spring-mass bounce (falls with step rate) plus Minetti limb work (rises with it), at your speed. Shaded: within 1% of the minimum.',
            ...sw.assumptions.map(a => a.charAt(0).toUpperCase() + a.slice(1) + '.'),
            sw.calibrated.vertical || sw.calibrated.internal ? 'Calibrated to this clip, so the curve passes through your own numbers.' : 'Not calibrated to this clip.'
        ]));
        card.appendChild(el('p', 'sl-chart-kpi', `Min ${sw.optimumSpm} · you ${e.cadence.toFixed(0)} spm`
            + (sw.plus5 ? ` · +5%: ${sw.plus5.deltaPct > 0 ? '+' : ''}${sw.plus5.deltaPct.toFixed(1)}%` : '')));
        const c = document.createElement('canvas');
        card.appendChild(c);
        const det = document.createElement('details');
        det.appendChild(el('summary', '', 'Table'));
        const t = el('table', 'sl-datatable');
        const head = document.createElement('tr');
        for (const hcell of ['spm', 'bounce', 'limbs', 'total']) head.appendChild(el('th', '', hcell));
        t.appendChild(head);
        const step = Math.max(1, Math.round(sw.points.length / 10));
        for (let i = 0; i < sw.points.length; i += step) {
            const p = sw.points[i];
            const tr = document.createElement('tr');
            for (const v of [p.spm, p.vertical.toFixed(3), p.internal.toFixed(3), p.total.toFixed(3)]) tr.appendChild(el('td', '', String(v)));
            t.appendChild(tr);
        }
        const wrap = el('div', 'sl-tablewrap');
        wrap.appendChild(t);
        det.appendChild(wrap);
        card.appendChild(det);
        grid.appendChild(card);
        scheduleChart(c, () => drawSweep(c, sw));
    }
    host.appendChild(grid);

    if (e.levers && e.levers.length) {
        const gh = el('div', 'sl-grouphead', 'What moves the cost');
        gh.appendChild(tip('Ranked by the strength of the evidence linking each variable to running economy (Van Hooren et al. 2024), then by the modeled effect. Technique explains about 4–12% of economy differences between runners.'));
        host.appendChild(gh);
        const list = el('div', 'sl-levers');
        const STRENGTH = { moderate: 'moderate evidence', small: 'small evidence', trivial: 'no link', untested: 'untested' };
        for (const l of e.levers) {
            const card = el('div', `sl-lever ev-${l.evidence.strength}`);
            const head = el('div', 'sl-lever-head');
            head.appendChild(el('span', 'sl-lever-title', l.title));
            const spec = METRIC_BY_ID[l.metric];
            head.appendChild(el('span', 'sl-lever-value', `${fmt(l.value, spec ? spec.decimals : 2)} ${fmtUnit(l.unit)}`));
            card.appendChild(head);
            const evid = el('div', 'sl-lever-evidence');
            evid.appendChild(el('span', 'sl-conf', STRENGTH[l.evidence.strength] || l.evidence.strength));
            const more = [l.advice];
            if (l.evidence.r != null) more.push(`r = ${l.evidence.r.toFixed(2)} with running economy.`);
            if (l.check) more.push(`Spring-mass check: predicted stance drop ${l.check.predictedCm.toFixed(1)} cm, measured ${l.check.measuredCm.toFixed(1)} cm (${l.check.verdict}).`);
            evid.appendChild(tip(more));
            card.appendChild(evid);
            if (l.modeled && l.modeled.text) card.appendChild(el('p', 'sl-lever-model', l.modeled.text));
            list.appendChild(card);
        }
        host.appendChild(list);
    }

    const foot = el('p', 'sl-empty-note sl-mech-foot', 'Mechanical, not metabolic. 2D only. ');
    foot.appendChild(tip(e.caveats || []));
    host.appendChild(foot);
}

function renderMetricGrid(r) {
    const host = $('sl-pane-metrics');
    host.innerHTML = '';
    for (const g of GROUPS) {
        const ids = METRICS.filter(m => m.dimension === g.id).map(m => m.id);
        if (!ids.length) continue;
        host.appendChild(el('div', 'sl-grouphead', g.label));
        const grid = el('div', 'sl-grid');
        for (const id of ids) {
            const card = metricCard(r, id);
            if (card) grid.appendChild(card);
        }
        host.appendChild(grid);
    }
}

function metricCard(r, id) {
    const m = r.metrics[id];
    const spec = METRIC_BY_ID[id];
    if (!m || !spec) return null;
    const card = el('button', 'sl-mcard');
    card.type = 'button';
    if (m.confidence === 'unavailable') card.classList.add('is-unavailable');

    const head = el('div', 'sl-mcard-head');
    head.appendChild(el('span', 'sl-mcard-label', m.label));
    head.appendChild(el('span', `sl-conf ${m.confidence}`, CONFIDENCE_COPY[m.confidence].label));
    card.appendChild(head);

    const band = bandFor(id, { speedMs: r.capture.speedMs });
    const sides = el('div', 'sl-sides');
    const slots = m.sided ? [['L', 'Left'], ['R', 'Right']] : [[null, 'Both sides']];
    for (const [key, label] of slots) {
        const slot = key ? m.sides[key] : m.combined;
        const cell = document.createElement('div');
        const lab = el('div', 'sl-side-label');
        lab.appendChild(document.createTextNode(label + ' '));
        /* the dash marks the right side everywhere in this app, so left and
           right are never told apart by color alone */
        if (key === 'R') lab.appendChild(el('span', 'sl-dash', '- -'));
        cell.appendChild(lab);
        const v = el('div', 'sl-side-value');
        if (id === 'strikePattern') {
            v.textContent = slot && slot.klass ? slot.klass : '—';
        } else {
            const conv = convert(slot ? slot.value : null, m.unit, S.units);
            v.textContent = slot && slot.value != null
                ? `${fmt(conv.value, m.decimals)}${slot.ci95 != null ? ` ± ${fmt(convert(slot.ci95, m.unit, S.units).value, m.decimals)}` : ''}`
                : '—';
            if (slot && slot.value != null) v.appendChild(el('span', 'sl-unit', fmtUnit(conv.unit)));
        }
        cell.appendChild(v);
        cell.setAttribute('aria-label', announce(m, key));
        sides.appendChild(cell);
    }
    card.appendChild(sides);

    const primary = m.sided ? m.sides.L : m.combined;
    if (primary && primary.value != null && id !== 'strikePattern') {
        const c = document.createElement('canvas');
        card.appendChild(c);
        scheduleChart(c, () => drawRangeBar(c, { value: primary.value, ci95: primary.ci95, band }));
    }

    const foot = el('div', 'sl-mcard-foot');
    const scored = r.scores.perMetric[id];
    const status = scored ? (m.sided ? scored.sides.L.status : (scored.combined ? scored.combined.status : 'unscored')) : 'unscored';
    const st = el('span', 'sl-status');
    st.appendChild(el('span', '', STATUS_GLYPH[status]));
    st.appendChild(el('span', '', STATUS_COPY[status]));
    foot.appendChild(st);
    if (m.asymmetryIndex != null) {
        const cls = m.asymmetryIndex > ASYMMETRY_NOTABLE ? 'notable' : m.asymmetryIndex > ASYMMETRY_ATTENTION ? 'attention' : '';
        foot.appendChild(el('span', `sl-ai ${cls}`, `L/R ${m.asymmetryIndex.toFixed(1)}%`));
    }
    card.appendChild(foot);

    const note = (m.sided ? m.sides.L.note : (m.combined && m.combined.note));
    if (note) card.title = note;

    card.onclick = () => openSheet(id, r);
    return card;
}

const CYCLE_SERIES = [
    { key: 'kneeFlex', label: 'Knee flexion', unit: '°', blurb: 'Mean across strides with a ±1 SD band. The width of the band is how consistent you are, which no single number shows.' },
    { key: 'hipExt', label: 'Hip angle', unit: '°', blurb: 'Thigh relative to the trunk axis. Positive is behind you.' },
    { key: 'footAngle', label: 'Foot angle', unit: '°', blurb: 'Heel-to-toe relative to horizontal. Positive is toe-up.' },
    { key: 'shank', label: 'Shank angle', unit: '°', blurb: 'Shin from vertical. Positive means the knee is behind the ankle.' },
    { key: 'ankleDf', label: 'Ankle angle', unit: '°', blurb: 'Relative to an assumed neutral, so read the shape rather than the offset.' },
    { key: 'elbow', label: 'Elbow angle', unit: '°', blurb: 'Interior shoulder-elbow-wrist angle.' },
    /* from the 26-degree-of-freedom movement model */
    { key: 'mHipFlex', label: 'Hip flexion (model)', unit: '°', blurb: 'Fitted thigh relative to the trunk. Positive is in front of you. Fitted with every segment at its own constant length, so landmark noise does not make the limbs breathe.' },
    { key: 'mKneeFlex', label: 'Knee flexion (model)', unit: '°', blurb: 'Fitted thigh minus fitted shank. The swing peak is how tightly the leg folds.' },
    { key: 'mAnkle', label: 'Ankle, foot plane (model)', unit: '°', blurb: 'Shin against the fitted sole line. Zero is a flat foot under a vertical shin, positive is toes up — no assumed neutral.' },
    { key: 'mThighVel', label: 'Thigh angular velocity (model)', unit: '°/s', blurb: 'Rate of the fitted thigh. Negative is sweeping backward; where it crosses zero before contact is when retraction begins.' },
    { key: 'mKneeVel', label: 'Knee angular velocity (model)', unit: '°/s', blurb: 'Positive is bending. The fold-and-extend of swing is the largest part of the internal work.' },
    { key: 'mShoulder', label: 'Shoulder flexion (model)', unit: '°', blurb: 'Upper arm relative to the trunk. Should mirror the OPPOSITE leg\'s hip curve.' },
    { key: 'mPelvisTurn', label: 'Pelvis turn (model)', unit: '°', blurb: 'Rotation about the long axis of the body; positive is this side forward. Uses an average hip width, so read the shape and the timing before the size.' },
    { key: 'mShoulderTurn', label: 'Shoulder turn (model)', unit: '°', blurb: 'Rotation of the shoulders; positive is this side forward. It should run against the pelvis. Uses an average shoulder width.' }
];

function renderCycles(r) {
    const host = $('sl-pane-cycle');
    host.innerHTML = '';
    if (!r._internal) {
        host.appendChild(el('p', 'sl-empty-note', 'Curves are available for the analysis in this session. Re-run a stored analysis to see them.'));
        return;
    }
    const intro = el('p', 'sl-empty-note', 'Mean of all strides ± 1 SD. Left solid, right dashed. ');
    intro.appendChild(tip('Each stride is resampled to 0–100% of the gait cycle. The shaded left region is stance. "(model)" curves come from the fitted skeleton.'));
    host.appendChild(intro);
    const grid = el('div', 'sl-charts');
    for (const s of CYCLE_SERIES) {
        const L = gaitCycleCurves(r, s.key, 'L');
        const R = gaitCycleCurves(r, s.key, 'R');
        if (!L && !R) continue;
        const card = el('div', 'sl-chart');
        const hd = el('div', 'sl-chart-head');
        hd.appendChild(el('h4', '', s.label));
        hd.appendChild(tip(s.blurb));
        card.appendChild(hd);
        const c = document.createElement('canvas');
        card.appendChild(c);
        const sets = [];
        if (L) sets.push({ ...L, side: 'L', label: 'left' });
        if (R) sets.push({ ...R, side: 'R', label: 'right' });
        card.appendChild(dataTable(sets, s.unit));
        grid.appendChild(card);
        scheduleChart(c, () => drawGaitCycle(c, sets, { yLabel: s.unit }));
    }
    host.appendChild(grid);
}

/** Every chart has a table alternative reachable from the chart. */
function dataTable(sets, unit) {
    const det = document.createElement('details');
    det.appendChild(el('summary', '', 'Show as a table'));
    const wrap = el('div', 'sl-tablewrap');
    const t = el('table', 'sl-datatable');
    const head = document.createElement('tr');
    head.appendChild(el('th', '', `cycle %`));
    for (const s of sets) head.appendChild(el('th', '', `${s.label} (${unit})`));
    t.appendChild(head);
    for (let p = 0; p <= 100; p += 10) {
        const i = Math.round(p / 100 * (sets[0].mean.length - 1));
        const tr = document.createElement('tr');
        tr.appendChild(el('td', '', String(p)));
        for (const s of sets) tr.appendChild(el('td', '', fmt(s.mean[i], 1)));
        t.appendChild(tr);
    }
    wrap.appendChild(t);
    det.appendChild(wrap);
    return det;
}

const STRIDE_METRICS = ['gct', 'stepTime', 'peakKneeFlexionStance', 'footStrikeAngle'];

function renderStrides(r) {
    const host = $('sl-pane-strides');
    host.innerHTML = '';
    if (!r._internal) {
        host.appendChild(el('p', 'sl-empty-note', 'Per-stride values are available for the analysis in this session.'));
        return;
    }
    host.appendChild(el('p', 'sl-empty-note',
        'One point per stride, so variability is visible rather than averaged away. Left is a filled circle, right an open square.'));
    const grid = el('div', 'sl-charts');
    const strides = r._internal.strides;
    for (const id of STRIDE_METRICS) {
        const m = r.metrics[id];
        if (!m || m.confidence === 'unavailable') continue;
        const card = el('div', 'sl-chart');
        card.appendChild(el('h4', '', m.label));
        card.appendChild(el('p', '', `${m.unit ? fmtUnit(m.unit) : ''} · ${strides.L.length} left, ${strides.R.length} right`));
        const c = document.createElement('canvas');
        card.appendChild(c);
        const sets = ['L', 'R'].map(side => ({
            side,
            values: strides[side].map(st => strideValue(r, st, id, side))
        }));
        grid.appendChild(card);
        scheduleChart(c, () => drawStrideDots(c, sets, { yLabel: fmtUnit(m.unit) }));
    }
    host.appendChild(grid);
}

function strideValue(r, st, id, side) {
    switch (id) {
        case 'gct': return st.stanceTime * 1000;
        case 'stepTime': return st.stepTime * 1000;
        case 'peakKneeFlexionStance': {
            const arr = r._internal.series.kneeFlex[side];
            let best = -Infinity;
            for (let i = st.i0; i <= Math.min(arr.length - 1, st.i1); i++) if (arr[i] > best) best = arr[i];
            return Number.isFinite(best) ? best : NaN;
        }
        case 'footStrikeAngle': return r._internal.series.footAngle[side][st.i0];
        default: return NaN;
    }
}

/* ============================================================
   Player
   ============================================================ */

let playerState = null;

function stopPlayer() {
    if (!playerState) return;
    playerState.clock?.dispose();
    if (playerState.syntheticRaf != null) cancelAnimationFrame(playerState.syntheticRaf);
    if (playerState.drawRetryRaf != null) cancelAnimationFrame(playerState.drawRetryRaf);
    playerState.video?.pause();
    playerState = null;
    S.playing = false;
}

function wirePlayer() {
    $('sl-play').addEventListener('click', togglePlay);
    $('sl-prev').addEventListener('click', () => step(-1));
    $('sl-next').addEventListener('click', () => step(1));
    $('sl-scrub').addEventListener('input', (e) => seekFraction(Number(e.target.value) / 1000));
    $('sl-scrub').addEventListener('keydown', (e) => {
        const n = e.shiftKey ? 10 : 1;
        if (e.key === 'ArrowLeft') { e.preventDefault(); step(-n); }
        if (e.key === 'ArrowRight') { e.preventDefault(); step(n); }
    });
    $('sl-rate').addEventListener('change', () => {
        if (playerState && playerState.video) playerState.video.playbackRate = playbackRate();
    });
    for (const id of OVERLAY_LAYERS) {
        const el = $(`sl-l-${id}`);
        if (el) el.addEventListener('change', drawPlayerFrame);
    }
    const preset = $('sl-overlay-preset');
    if (preset) preset.addEventListener('change', () => applyOverlayPreset(preset.value));
    if (preset) applyOverlayPreset(preset.value);
    let resizePending = false;
    const redraw = () => {
        if (resizePending) return;
        resizePending = true;
        requestAnimationFrame(() => {
            resizePending = false;
            if (!playerState) return;
            playerState.theme = themeFrom($('sl-viewport'));
            drawPlayerFrame();
            repaintCharts();
        });
    };
    window.addEventListener('resize', redraw);
    new ResizeObserver(redraw).observe($('sl-player'));
    new MutationObserver(redraw).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
}

/**
 * The ground, as the lowest foot landmark anywhere in the clip. Approximate by
 * construction — it assumes a level surface — and used only to draw a
 * reference line, never to measure anything.
 */
function estimateGround(result) {
    const S = result.series;
    const K = CANONICAL.length;
    let lowest = -Infinity;
    for (const name of ['heelL', 'heelR', 'toeL', 'toeR']) {
        const c = CANONICAL.indexOf(name);
        for (let f = 0; f < S.n; f++) {
            if (!(S.vis[f * K + c] >= 0.5)) continue;
            const y = S.xy[(f * K + c) * 2 + 1];
            if (Number.isFinite(y) && y > lowest) lowest = y;
        }
    }
    return Number.isFinite(lowest) && lowest > -Infinity ? lowest : null;
}

function setupPlayer(result, synthetic) {
    stopPlayer();
    S.playing = false;
    const reliability = playbackReliability(result.series);
    const drawn = displayPose({ ...result.series, vis: reliability.vis });
    const series = { ...result.series, vis: reliability.vis, xy: drawn.xy };
    const video = $('sl-video');
    video.pause();
    video.onseeked = video.ontimeupdate = video.onended = null;
    $('sl-play').innerHTML = '<i class="fas fa-play"></i>';
    if (result._internal) result._internal.groundY = estimateGround(result);
    playerState = {
        result, series, reliability, drawn, synthetic: !!synthetic,
        /* the clip's clock runs this many times slower than the runner's */
        slow: result.capture.slowMotion || 1,
        movement: movementTimeline(result),
        frame: 0,
        n: series ? series.n : 0,
        video: synthetic ? null : video,
        theme: themeFrom($('sl-viewport'))
    };
    if (synthetic || !S.videoUrl) {
        video.hidden = true;
        video.removeAttribute('src');
    } else {
        video.hidden = false;
        video.src = S.videoUrl;
        video.playbackRate = playbackRate();
        video.currentTime = clipTime(series.t[0], playerState.slow);
        syncOverlayToVideo(video, series);
        video.onended = () => { S.playing = false; $('sl-play').innerHTML = '<i class="fas fa-play"></i>'; };
    }
    /* On a phone the player is sized to the clip, so a landscape clip does
       not sit in a square of empty space and a portrait one is not cut short. */
    const host = $('sl-player');
    if (window.matchMedia('(max-width: 720px)').matches && series && series.width > 0) {
        const wPx = host.clientWidth || window.innerWidth;
        const ideal = wPx * series.height / series.width;
        host.style.height = `${Math.round(Math.max(200, Math.min(window.innerHeight * 0.66, ideal)))}px`;
    } else {
        host.style.height = '';
    }
    renderEventTrack(result);
    drawPlayerFrame();
}

function renderEventTrack(result) {
    const track = $('sl-eventtrack');
    track.innerHTML = '';
    const t0 = result.series.t[0];
    const t1 = result.series.t[result.series.n - 1];
    const span = t1 - t0 || 1;
    const add = (t, cls) => {
        const s = document.createElement('span');
        s.className = cls;
        s.style.left = `${((t - t0) / span) * 100}%`;
        track.appendChild(s);
    };
    for (const e of result.events.strikes) add(e.t, e.side === 'R' ? 'r' : '');
    for (const e of result.events.toeoffs) add(e.t, `off ${e.side === 'R' ? 'r' : ''}`);
}

function nearestFrame(times, t) {
    let lo = 0, hi = times.length - 1;
    if (t <= times[0]) return 0;
    if (t >= times[hi]) return hi;
    while (hi - lo > 1) {
        const m = (lo + hi) >> 1;
        if (times[m] <= t) lo = m; else hi = m;
    }
    return (t - times[lo]) < (times[hi] - t) ? lo : hi;
}

/**
 * Where to seek for the frame at a real time. Browsers cut a seek to whole
 * microseconds, and a hair before a frame's time shows the frame before it.
 */
function clipTime(t, slow) {
    return Math.ceil(t * slow * 1e6 + 0.5) / 1e6;
}

/** Playback speed counts from real time, also for a clip stored slowed down. */
function playbackRate() {
    return Math.min(16, Number($('sl-rate').value) * (playerState?.slow || 1));
}

function togglePlay() {
    if (!playerState) return;
    const state = playerState;
    if (playerState.video && !playerState.video.hidden) {
        if (playerState.video.paused) {
            const times = playerState.series.t;
            if (playerState.video.currentTime >= times[times.length - 1] * state.slow - 0.001)
                playerState.video.currentTime = clipTime(times[0], state.slow);
            playerState.video.play().then(() => { if (playerState === state) $('sl-play').innerHTML = '<i class="fas fa-pause"></i>'; })
                .catch(() => { if (playerState === state) $('sl-play').innerHTML = '<i class="fas fa-play"></i>'; });
        }
        else { playerState.video.pause(); $('sl-play').innerHTML = '<i class="fas fa-play"></i>'; }
        return;
    }
    S.playing = !S.playing;
    if (state.syntheticRaf != null) cancelAnimationFrame(state.syntheticRaf);
    state.syntheticRaf = null;
    playerState.syntheticWall = null;
    playerState.syntheticTime = playerState.series.t[playerState.frame];
    $('sl-play').innerHTML = S.playing ? '<i class="fas fa-pause"></i>' : '<i class="fas fa-play"></i>';
    if (S.playing) tickSynthetic();
}

function tickSynthetic() {
    if (!S.playing || !playerState) return;
    const state = playerState, now = performance.now();
    const rate = Number($('sl-rate').value);
    const times = state.series.t;
    const elapsed = state.syntheticWall == null ? 0 : (now - state.syntheticWall) / 1000;
    state.syntheticWall = now;
    state.syntheticTime = (state.syntheticTime ?? times[state.frame]) + elapsed * rate;
    if (state.syntheticTime > times[times.length - 1]) state.syntheticTime = times[0];
    state.frame = nearestFrame(times, state.syntheticTime);
    $('sl-scrub').value = String(Math.round(playerState.frame / Math.max(1, playerState.n - 1) * 1000));
    drawPlayerFrame();
    state.syntheticRaf = requestAnimationFrame(() => { if (playerState === state) tickSynthetic(); });
}

function step(n) {
    if (!playerState) return;
    S.playing = false;
    if (playerState.syntheticRaf != null) cancelAnimationFrame(playerState.syntheticRaf);
    playerState.syntheticRaf = null;
    $('sl-play').innerHTML = '<i class="fas fa-play"></i>';
    playerState.frame = Math.max(0, Math.min(playerState.n - 1, playerState.frame + n));
    if (playerState.video && !playerState.video.hidden) {
        playerState.video.pause();
        playerState.video.currentTime = clipTime(playerState.series.t[playerState.frame], playerState.slow);
    }
    $('sl-scrub').value = String(Math.round(playerState.frame / Math.max(1, playerState.n - 1) * 1000));
    drawPlayerFrame();
}

function seekFraction(f) {
    if (!playerState) return;
    f = Number.isFinite(f) ? Math.max(0, Math.min(1, f)) : 0;
    playerState.frame = Math.round(f * (playerState.n - 1));
    playerState.syntheticTime = playerState.series.t[playerState.frame];
    playerState.syntheticWall = performance.now();
    if (playerState.video && !playerState.video.hidden) {
        playerState.video.currentTime = clipTime(playerState.series.t[playerState.frame], playerState.slow);
    }
    drawPlayerFrame();
}

/** Bind this analysis to a disposable presentation clock. The independent
 * watchdog recovers callback stalls without queuing old poses. Seeking forces
 * a redraw, and retired analyses cannot change the current player's frame. */
function syncOverlayToVideo(video, series) {
    const state = playerState;
    state.clock = createPlaybackClock(video, {
        start: series.t[0] * state.slow, end: series.t[series.n - 1] * state.slow,
        onFrame: (time, { force }) => {
            if (playerState !== state) return;
            const frame = nearestFrame(series.t, time / state.slow);
            if (frame === state.frame && state.rendered && !force) return;
            state.frame = frame;
            $('sl-scrub').value = String(Math.round(frame / Math.max(1, series.n - 1) * 1000));
            paintPlayerFrame();
        },
        onEnd: () => { if (playerState === state) $('sl-play').innerHTML = '<i class="fas fa-play"></i>'; },
        onError: () => recoverPlayerRender(state)
    });
}

function recoverPlayerRender(state) {
    if (playerState !== state) return;
    state.renderErrors = (state.renderErrors || 0) + 1;
    state.rendered = false;
    const canvas = $('sl-overlay');
    canvas.width = canvas.width; // reset pixels, clips, transforms and an interrupted save stack
    canvas.dataset.renderErrors = String(state.renderErrors);
}

function drawPlayerFrame() {
    const state = playerState;
    if (!state) return;
    try { paintPlayerFrame(); }
    catch {
        recoverPlayerRender(state);
        if (state.clock) state.clock.requestRedraw(state.series.t[state.frame] * state.slow);
        else if (state.drawRetryRaf == null) state.drawRetryRaf = requestAnimationFrame(() => {
            state.drawRetryRaf = null;
            if (playerState !== state) return;
            try { paintPlayerFrame(); } catch { recoverPlayerRender(state); }
        });
    }
}

function paintPlayerFrame() {
    if (!playerState) return;
    const { series, result } = playerState;
    const host = $('sl-player');
    if (window.matchMedia('(max-width: 720px)').matches && series?.width > 0) {
        host.style.height = `${Math.round(Math.max(160, Math.min(innerHeight * 0.62, host.clientWidth * series.height / series.width)))}px`;
    } else host.style.height = '';
    const rect = host.getBoundingClientRect();
    if (!rect.width) return;
    const canvas = $('sl-overlay');
    const ctx = fitCanvas(canvas, rect.width, rect.height, true);
    ctx.clearRect(0, 0, rect.width, rect.height);

    const box = playerState.video && !playerState.video.hidden && playerState.video.videoWidth
        ? contain(playerState.video.videoWidth, playerState.video.videoHeight, rect.width, rect.height)
        : contain(series.width, series.height, rect.width, rect.height);

    if (!playerState.video || playerState.video.hidden) {
        ctx.fillStyle = playerState.theme.bg;
        ctx.fillRect(box.x, box.y, box.w, box.h);
        ctx.strokeStyle = playerState.theme.line;
        ctx.strokeRect(box.x + 0.5, box.y + 0.5, box.w - 1, box.h - 1);
        /* ground line, so a synthetic runner is not floating in a void */
        ctx.beginPath();
        ctx.moveTo(box.x, box.y + box.h * 0.955);
        ctx.lineTo(box.x + box.w, box.y + box.h * 0.955);
        ctx.strokeStyle = playerState.theme.line;
        ctx.stroke();
    }

    const f = playerState.frame;
    if (!Number.isInteger(f) || f < 0 || f >= series.n) return;
    const K = CANONICAL.length;
    const xy = new Float64Array(K * 2);
    const vis = new Float64Array(K);
    for (let c = 0; c < K; c++) {
        xy[c * 2] = series.xy[(f * K + c) * 2];
        xy[c * 2 + 1] = series.xy[(f * K + c) * 2 + 1];
        vis[c] = playerState.drawn.vis[f * K + c];
    }

    const tNow = series.t[f];
    /* a joint lost for a moment is bridged and drawn faint; the labels stay.
       Only a leg that is really gone takes them away. */
    const uncertain = !!(playerState.drawn.lost.L[f] && playerState.reliability.sides.L[f]
        || playerState.drawn.lost.R[f] && playerState.reliability.sides.R[f]);
    const near = [...result.events.strikes, ...result.events.toeoffs]
        .map(e => ({ e, d: Math.abs(e.t - tNow) }))
        .sort((a, b) => a.d - b.d)[0];
    const label = near && near.d < 0.035
        ? `${near.e.kind === 'strike' ? 'foot strike' : 'toe-off'} · ${near.e.side === 'L' ? 'left' : 'right'}`
        : null;

    ctx.save();
    ctx.translate(box.x, box.y);
    drawOverlay(ctx, {
        xy, vis, w: box.w, h: box.h, theme: playerState.theme,
        layers: currentLayers(),
        angles: uncertain ? null : liveAngles(result, f),
        trails: $('sl-l-trails').checked ? buildTrails({ ...result, series }, f, playerState.reliability.sides) : null,
        com: uncertain ? null : comAt(result, f),
        readout: !uncertain && $('sl-l-readout').checked ? frameReadout(result, f) : null,
        phase: uncertain ? null : phaseAt(result, f),
        measures: !uncertain && $('sl-l-measures').checked ? measuresAt(result, f) : null,
        metersPerPx: metersPerCanvasPx(result, f, box.w),
        mech: uncertain ? null : mechAt(result, f),
        eventLabel: uncertain ? null : label
    });
    ctx.restore();

    playerState.rendered = true;
    canvas.dataset.frame = String(f);
    canvas.dataset.mediaTime = String(tNow);
    canvas.dataset.renderErrors = String(playerState.renderErrors || 0);
    canvas.dataset.poseMasked = String(playerState.reliability.mask.subarray(f * K, (f + 1) * K).reduce((sum, value) => sum + value, 0));

    $('sl-time').textContent = `${tNow.toFixed(3)} s`;
    const movementIndex = timelineIndex(playerState.movement, tNow);
    const movement = playerState.movement[movementIndex];
    for (const id of ['stride', 'cadence']) {
        const score = movement[id];
        $(`sl-live-${id}`).textContent = score == null ? '—' : Math.round(score * 100);
        $(`sl-live-${id}-bar`).value = score == null ? 0 : score * 100;
        $(`sl-live-${id}-bar`).setAttribute('aria-valuetext', score == null ? 'Unavailable' : `${Math.round(score * 100)} out of 100`);
        $(`sl-live-${id}`).closest('.sl-live-card').classList.toggle('is-scored', score != null);
        const history = playerState.movement.slice(0, movementIndex + 1).filter(point => point.time >= tNow - 4);
        let path = '', pen = false;
        for (const point of history) {
            if (point[id] == null) { pen = false; continue; }
            const x = Math.max(0, Math.min(100, (point.time - tNow + 4) * 25));
            const y = 22 - point[id] * 20;
            path += `${pen ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)} `;
            pen = true;
        }
        $(`sl-live-${id}-trend`).setAttribute('d', path);
    }
    $('sl-live-context').textContent = !result.movementSamples?.length
        ? 'Scores unavailable' : movement.spm == null
            ? movement.cycles >= 2 ? 'Low confidence' : 'Awaiting strides'
            : `${Math.round(movement.spm)} spm · ${movement.cycles} cycles`;
}

/**
 * A point of the engine's frame, in the picture's normalized coordinates. The
 * engine works y-up, with the runner always heading right and the ground
 * level; the clip may be none of those.
 */
function toPicture(result, x, y) {
    const { width: W, height: H } = result.series;
    const px = (result.capture.mirrored ? W - x : x) - W / 2, py = H / 2 - y;
    const a = (result._internal?.levelDeg || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    return { x: (px * c + py * s) / W + 0.5, y: (py * c - px * s) / H + 0.5 };
}

/**
 * The whole-body center of mass at one frame, in normalized coordinates.
 * The engine works in a y-up pixel frame, so it has to be converted back for
 * the overlay, which draws in image coordinates.
 */
function comAt(result, frame) {
    const com = result._internal && result._internal.com;
    if (!com || !Number.isFinite(com.x[frame])) return null;
    return toPicture(result, com.x[frame], com.y[frame]);
}

/**
 * The mechanics layer at one frame: the fitted rigid skeleton, the center of
 * mass with its forward-speed change, and three live numbers. Everything in
 * normalized image coordinates, mirrored back if the engine flipped the clip.
 */
const MODEL_BONES = [['pelvis', 'neck'], ['neck', 'headCenter'], ['hipL', 'hipR'],
    ...['L', 'R'].flatMap(s => [['hip' + s, 'knee' + s], ['knee' + s, 'ankle' + s], ['ankle' + s, 'heel' + s],
        ['heel' + s, 'toe' + s], ['ankle' + s, 'toe' + s], ['shoulder' + s, 'elbow' + s], ['elbow' + s, 'wrist' + s]])];
function mechAt(result, f) {
    const inner = result._internal;
    if (!inner || !inner.model || !inner.model.available) return null;
    const { model, energy, scale } = inner;
    const mir = result.capture.mirrored;
    const P = (name) => {
        const t = (model.measurementTracks || model.tracks)[name];
        if (!t || !Number.isFinite(t.x[f])) return null;
        const p = toImage(model.camera, t.x[f], t.y[f]);
        return toPicture(result, p.x, p.y);
    };
    const bones = [];
    for (const [a, b] of MODEL_BONES) { const pa = P(a), pb = P(b); if (pa && pb) bones.push([pa, pb]); }
    const out = { bones, fwd: mir ? -1 : 1, rows: [] };
    if (energy && scale && scale.mPerPxMedian > 0) {
        if (!energy._means) {
            const m = (a) => { let s = 0, n = 0; for (const v of a) if (Number.isFinite(v)) { s += v; n++; } return n ? s / n : NaN; };
            energy._means = { y: m(energy.com.y), vx: m(energy.com.vx) };
        }
        const mpp = scale.mPerPxMedian;
        const cx = energy.com.x[f] / mpp, cy = energy.com.y[f] / mpp;
        if (Number.isFinite(cx) && Number.isFinite(cy)) { const p = toImage(model.camera, cx, cy); out.com = toPicture(result, p.x, p.y); }
        const dh = (energy.com.y[f] - energy._means.y) * 100;
        const dv = energy.com.vx[f] - energy._means.vx;
        let limbs = 0;
        for (const k of ['legL', 'legR', 'armL', 'armR']) limbs += energy.groups[k][f];
        out.dv = dv;
        if (Number.isFinite(dh)) out.rows.push({ label: 'CoM height', value: `${dh >= 0 ? '+' : ''}${dh.toFixed(1)} cm` });
        if (Number.isFinite(dv)) out.rows.push({ label: 'CoM speed', value: `${dv >= 0 ? '+' : ''}${dv.toFixed(2)} m/s` });
        if (Number.isFinite(limbs)) out.rows.push({ label: 'Limb energy', value: `${limbs.toFixed(2)} J/kg` });
    }
    return out;
}

const OVERLAY_LAYERS = ['skeleton', 'angles', 'guides', 'readout', 'phase', 'measures', 'trails', 'events', 'com', 'mechanics'];

/* Three densities, because the right amount of annotation depends on what you
   are doing. "Clean" is for showing somebody the video; "analytical" adds measurement detail; "everything" is for reading one frame carefully. */
const OVERLAY_PRESETS = {
    clean: { skeleton: 1, angles: 0, guides: 0, readout: 0, phase: 0, measures: 0, trails: 0, events: 1, com: 0, mechanics: 1 },
    analytical: { skeleton: 1, angles: 1, guides: 1, readout: 1, phase: 1, measures: 1, trails: 0, events: 1, com: 1, mechanics: 1 },
    everything: { skeleton: 1, angles: 1, guides: 1, readout: 1, phase: 1, measures: 1, trails: 1, events: 1, com: 1, mechanics: 1 }
};

function applyOverlayPreset(name) {
    const p = OVERLAY_PRESETS[name];
    if (!p) return;
    for (const id of OVERLAY_LAYERS) {
        const el = $(`sl-l-${id}`);
        if (el) el.checked = !!p[id];
    }
    drawPlayerFrame();
}

function currentLayers() {
    const out = {};
    for (const id of OVERLAY_LAYERS) {
        const el = $(`sl-l-${id}`);
        out[id] = el ? el.checked : true;
    }
    return out;
}

/**
 * Angle annotations with THIS FRAME's value attached.
 *
 * The arc and the number come from the same place: `metric` names the
 * per-frame series the engine computed, so the drawing and the reading cannot
 * describe different joints or disagree about a sign convention.
 */
function liveAngles(result, frame) {
    const S = result._internal && result._internal.series;
    const specs = anglesFor(result.capture.view);
    if (!S) return specs;
    return specs.map(spec => {
        const src = S[spec.metric];
        const arr = src && (src[spec.side] || src);
        const v = arr && Number.isFinite(arr[frame]) ? arr[frame] : null;
        return { ...spec, text: v == null ? null : `${spec.label}  ${v.toFixed(0)}°` };
    });
}

/**
 * The values at this frame, for the heads-up readout.
 *
 * Deliberately different from the dashboard, which shows stride aggregates.
 * Stepping frame by frame through a contact and watching knee flexion rise is
 * how a gait cycle is actually read, and that needs the instantaneous value.
 */
function frameReadout(result, frame) {
    const inner = result._internal;
    if (!inner) return null;
    const S = inner.series;
    const rows = [];
    const at = (arr) => (arr && Number.isFinite(arr[frame]) ? arr[frame] : null);
    const deg = (label, arr, side) => {
        const v = at(arr);
        if (v == null) return null;
        return { label, value: `${v.toFixed(1)}°`, side };
    };

    if (result.capture.view === 'frontal') {
        rows.push(deg('pelvis', S.obliquity));
        rows.push(deg('knee', S.fppa && S.fppa.L, 'L'));
        rows.push(deg('knee', S.fppa && S.fppa.R, 'R'));
        rows.push(deg('lean', S.lateral));
    } else {
        rows.push(deg('knee', S.kneeFlex && S.kneeFlex.L, 'L'));
        rows.push(deg('knee', S.kneeFlex && S.kneeFlex.R, 'R'));
        rows.push(deg('hip', S.hipExt && S.hipExt.L, 'L'));
        rows.push(deg('foot', S.footAngle && S.footAngle.L, 'L'));
        rows.push(deg('trunk', S.trunkLean));
    }

    /* Center-of-mass height ABOVE THE GROUND, not above the bottom of the
       image — the frame edge is an arbitrary datum and a height measured from
       it is a number with no meaning. */
    const com = inner.com;
    const mpp = inner.scale && inner.scale.mPerPx;
    if (com && mpp && Number.isFinite(com.y[frame]) && Number.isFinite(mpp[frame])
        && Number.isFinite(inner.groundY)) {
        const groundUpPx = (1 - inner.groundY) * result.series.height;
        const above = (com.y[frame] - groundUpPx) * mpp[frame];
        if (above > 0) rows.push({ label: 'com ht', value: `${above.toFixed(2)} m`, dim: true });
    }

    const strides = (result.events.strides || []).filter(s => s.valid);
    const t = result.series.t[frame];
    const idx = strides.findIndex(s => t >= s.strike.t && t < s.nextStrike.t);
    return {
        rows: rows.filter(Boolean),
        time: t,
        frame,
        /* An oblique camera measures every planar angle in a plane the movement
           did not happen in. The findings say so at length; the frame itself
           should not stay silent about it while displaying those angles. */
        stride: [
            idx >= 0 ? `stride ${idx + 1}/${strides.length}` : null,
            result.capture.viewAuto === 'oblique' ? 'oblique view' : null
        ].filter(Boolean).join('  ·  ') || null
    };
}

/**
 * Which foot is on the ground now, and the stance blocks across the whole clip.
 *
 * The lanes make the event detection inspectable: if the two feet do not
 * alternate, the detection is wrong and it is visible without reading a number.
 */
function phaseAt(result, frame) {
    if (!$('sl-l-phase') || !$('sl-l-phase').checked) {
        /* the contact brackets still need to know who is down */
        return contactState(result, frame);
    }
    const state = contactState(result, frame);
    const t0 = result.series.t[0];
    const t1 = result.series.t[result.series.n - 1];
    const span = (t1 - t0) || 1;
    const lanes = { L: [], R: [] };
    /* a record reloaded from storage keeps its events but not its strides */
    for (const st of (result.events.strides || [])) {
        if (!st.toeoff) continue;
        lanes[st.side].push({
            from: Math.max(0, (st.strike.t - t0) / span),
            to: Math.min(1, (st.toeoff.t - t0) / span)
        });
    }
    return { ...state, lanes, playhead: (result.series.t[frame] - t0) / span };
}

function contactState(result, frame) {
    const t = result.series.t[frame];
    const out = { L: { stance: false }, R: { stance: false } };
    for (const st of (result.events.strides || [])) {
        if (!st.toeoff) continue;
        if (t >= st.strike.t && t <= st.toeoff.t) out[st.side].stance = true;
    }
    return out;
}

/**
 * Dimensioned callouts: overstride at the frames near a foot strike, and the
 * center-of-mass excursion across the stride containing this frame.
 */
const trusted = (c) => c === 'high' || c === 'medium';

function measuresAt(result, frame) {
    const inner = result._internal;
    if (!inner) return null;
    const t = result.series.t[frame];
    const K = CANONICAL.length;
    const S = result.series;
    const norm = (name, f) => ({
        x: S.xy[(f * K + CANONICAL.indexOf(name)) * 2],
        y: S.xy[(f * K + CANONICAL.indexOf(name)) * 2 + 1]
    });
    const out = {};

    /* ground: the lowest foot landmark seen in this clip */
    if (Number.isFinite(inner.groundY)) out.groundY = inner.groundY;

    /* overstride, only near a contact — it is defined at that instant */
    const strike = result.events.strikes
        .map(e => ({ e, d: Math.abs(e.t - t) }))
        .sort((p, q) => p.d - q.d)[0];
    if (strike && strike.d < 0.12) {
        const side = strike.e.side;
        const ankle = norm('ankle' + side, frame);
        const hipL = norm('hipL', frame), hipR = norm('hipR', frame);
        const hx = (hipL.x + hipR.x) / 2;
        const m = result.metrics.overstride.sides[side];
        /* A dimension line is an assertion. The engine already refuses to score
           or advise on a measurement below medium confidence; drawing it as a
           confident annotation on the frame would let the overlay contradict
           the report it belongs to. */
        if (Number.isFinite(ankle.x) && Number.isFinite(hx)
            && m && m.value != null && trusted(m.confidence)) {
            out.overstride = {
                x0: hx, x1: ankle.x, y: ankle.y - 0.03,
                text: `overstride ${m.value.toFixed(1)}% ht`
            };
        }
    }

    /* center-of-mass excursion across the stride containing this frame */
    const st = (result.events.strides || []).find(s => s.valid && t >= s.strike.t && t < s.nextStrike.t);
    const com = inner.com;
    const mCom = result.metrics.comVerticalOscillation.combined;
    if (st && com && mCom && mCom.value != null && trusted(mCom.confidence)) {
        let lo = Infinity, hi = -Infinity;
        for (let f = st.i0; f <= Math.min(S.n - 1, st.i1); f++) {
            const v = com.y[f];
            if (!Number.isFinite(v)) continue;
            lo = Math.min(lo, v); hi = Math.max(hi, v);
        }
        if (hi > lo) {
            const here = toPicture(result, com.x[frame], com.y[frame]);
            out.comBand = {
                x: Math.min(0.93, Math.max(0.07, here.x + 0.16)),
                yMin: toPicture(result, com.x[frame], hi).y,
                yMax: toPicture(result, com.x[frame], lo).y,
                text: `bounce ${mCom.value.toFixed(1)} cm`
            };
        }
    }
    return out;
}

/**
 * Meters per canvas pixel, for the scale bar.
 * The engine works in SOURCE pixels; the canvas draws the source width into
 * `boxW`, so the two scales have to be composed rather than confused.
 */
function metersPerCanvasPx(result, frame, boxW) {
    const inner = result._internal;
    const mpp = inner && inner.scale && inner.scale.mPerPx;
    if (!mpp || !Number.isFinite(mpp[frame]) || !(boxW > 0)) return null;
    return mpp[frame] * (result.series.width / boxW);
}

function buildTrails(result, frame, unreliable) {
    const series = result.series;
    const out = [];
    const from = Math.max(0, frame - 75);
    for (const [name, side] of [['toeL', 'L'], ['toeR', 'R']]) {
        const pts = poseTrail(series, name, from, frame);
        out.push({ side, pts });
    }
    /* the center-of-mass path, which is the one trace worth watching */
    const com = result._internal && result._internal.com;
    if (com) {
        const pts = [];
        for (let f = from; f <= frame; f++) {
            if (unreliable && (unreliable.L[f] || unreliable.R[f])) { pts.push(NaN, NaN); continue; }
            const p = toPicture(result, com.x[f], com.y[f]);
            pts.push(p.x, p.y);
        }
        out.push({ side: 'C', pts, color: null });
    }
    return out;
}

/* ============================================================
   Dock, sheet, history, compare
   ============================================================ */

/** The header tab that holds each result pane (workbench.js owns the tabs). */
const TAB_OF = { scores: 'scores', findings: 'findings', mechanics: 'mechanics', metrics: 'measures', cycle: 'strides', strides: 'strides', history: 'history', compare: 'history' };

/** Show one result pane, from anywhere. */
function selectPane(name) {
    window.Workbench.tab(TAB_OF[name] || name, { user: true });
    if (name === 'compare') $('sl-pane-compare').scrollIntoView({ block: 'start' });
}

function wireDock() {
    document.addEventListener('wb:tab', (e) => {
        if (e.detail.tab === 'history') { refreshHistory(); renderCompare(); }
        /* once the panel has its new width */
        requestAnimationFrame(() => requestAnimationFrame(repaintCharts));
    });
}

function wireSheet() {
    $('sl-sheet-close').addEventListener('click', closeSheet);
    $('sl-sheet').addEventListener('click', (e) => { if (e.target === $('sl-sheet')) closeSheet(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });
}

function openSheet(id, r) {
    const m = r.metrics[id];
    const spec = METRIC_BY_ID[id];
    if (!spec) return;
    $('sl-sheet-title').textContent = spec.label;
    const body = $('sl-sheet-body');
    body.innerHTML = '';

    body.appendChild(el('h4', '', 'What it is'));
    body.appendChild(el('p', '', spec.definition));
    body.appendChild(el('h4', '', 'How it is computed'));
    body.appendChild(el('p', '', spec.formula));

    body.appendChild(el('h4', '', 'Your value'));
    for (const [key, label] of (m.sided ? [['L', 'Left'], ['R', 'Right']] : [[null, 'Both sides']])) {
        const slot = key ? m.sides[key] : m.combined;
        const p = document.createElement('p');
        p.textContent = `${label}: ${slot && slot.value != null ? `${fmtWithCi(slot, spec)} ${fmtUnit(m.unit)} (${slot.n} stride${slot.n === 1 ? '' : 's'}, confidence ${CONFIDENCE_COPY[slot.confidence].label.toLowerCase()})` : 'not measured'}`;
        body.appendChild(p);
        if (slot && slot.note) body.appendChild(el('p', '', slot.note));
    }

    const band = bandFor(id, { speedMs: r.capture.speedMs });
    body.appendChild(el('h4', '', 'Reference range'));
    if (band) {
        const ref = REFERENCE_BY_ID[band.source];
        body.appendChild(el('p', '',
            `Typical ${band.optimal[0]} to ${band.optimal[1]} ${fmtUnit(m.unit)}, acceptable ${band.acceptable[0]} to ${band.acceptable[1]}.`
            + (band.conditions.speedMs && band.conditions.speedMs[1] < 99
                ? ` This band applies between ${band.conditions.speedMs[0]} and ${band.conditions.speedMs[1]} m/s.` : '')));
        if (band.comment) body.appendChild(el('p', '', band.comment));
        if (ref) {
            const p = document.createElement('p');
            p.appendChild(document.createTextNode(`Evidence strength: ${band.strength}. Source: `));
            const a = el('a', '', `${ref.authors}${ref.year ? `, ${ref.year}` : ''} — ${ref.title}`);
            a.href = ref.doi ? `https://doi.org/${ref.doi}` : 'science.html#references';
            a.target = '_blank'; a.rel = 'noopener';
            p.appendChild(a);
            body.appendChild(p);
            body.appendChild(el('p', '', ref.used));
        }
    } else {
        body.appendChild(el('p', '', 'No reference band is defined for this measurement, so it is reported and not scored. That is deliberate: inventing a range would be worse than leaving it unscored.'));
    }

    body.appendChild(el('h4', '', 'What limits its confidence'));
    body.appendChild(el('p', '', spec.drivers.length ? spec.drivers.join(', ') + '.' : 'Nothing beyond the general limits of pose estimation from a single camera.'));
    const link = el('p', '');
    const a = el('a', '', 'How this is measured, and what it cannot do');
    a.href = 'science.html';
    link.appendChild(a);
    body.appendChild(link);

    $('sl-sheet').hidden = false;
    $('sl-sheet-close').focus();
}

function openExercise(ex) {
    $('sl-sheet-title').textContent = ex.name;
    const body = $('sl-sheet-body');
    body.innerHTML = '';
    body.appendChild(el('h4', '', 'Dosage'));
    body.appendChild(el('p', '', ex.dosage));
    body.appendChild(el('h4', '', 'Set up'));
    body.appendChild(el('p', '', ex.setup));
    body.appendChild(el('h4', '', 'Cues'));
    const ul = document.createElement('ul');
    for (const c of ex.cues) ul.appendChild(el('li', '', c));
    body.appendChild(ul);
    body.appendChild(el('h4', '', 'Common errors'));
    const ul2 = document.createElement('ul');
    for (const c of ex.commonErrors) ul2.appendChild(el('li', '', c));
    body.appendChild(ul2);
    body.appendChild(el('h4', '', 'Safety'));
    body.appendChild(el('p', '', ex.contraindications + ' Stop any exercise that causes pain.'));
    body.appendChild(el('p', '', 'No demonstration video is included: it has to be shot or licensed, and taking somebody else’s is not an option. The cues above are what determines whether the movement is done well.'));
    $('sl-sheet').hidden = false;
}

function closeSheet() { $('sl-sheet').hidden = true; }

async function refreshHistory() {
    S.history = await store.listAnalyses().catch(() => []);
    const host = $('sl-pane-history');
    if (!host) return;
    host.innerHTML = '';
    if (!S.history.length) {
        host.appendChild(el('p', 'sl-empty-note',
            'Nothing stored yet. Analyses are kept in this browser on this device — there is no account and no server, so clearing site data deletes them. Export a bundle to keep them.'));
        return;
    }
    host.appendChild(el('p', 'sl-empty-note',
        'Stored in this browser only. Comparing a treadmill side view with an overground rear view is not meaningful, so compare is limited to analyses that match.'));
    const list = el('div', 'sl-hist');
    for (const a of S.history) {
        const row = el('div', 'sl-histrow');
        const left = document.createElement('div');
        left.appendChild(el('div', 'sl-hist-name', a.label || 'Untitled'));
        left.appendChild(el('div', 'sl-hist-meta',
            `${fmtDateTime(a.createdAt)} · ${a.capture.view} · ${a.capture.surface} · ${a.capture.fps.toFixed(0)} fps${a.synthetic ? ' · synthetic' : ''}`));
        row.appendChild(left);
        const actions = el('div', 'sl-hist-actions');
        const cmp = el('button', 'sl-btn', S.compareIds.includes(a.id) ? 'Selected' : 'Compare');
        cmp.onclick = () => {
            const i = S.compareIds.indexOf(a.id);
            if (i >= 0) S.compareIds.splice(i, 1);
            else { S.compareIds.push(a.id); if (S.compareIds.length > 2) S.compareIds.shift(); }
            refreshHistory();
        };
        const open = el('button', 'sl-btn', 'Open');
        open.onclick = () => openStoredAnalysis(a);
        const del = el('button', 'sl-btn', 'Delete');
        del.onclick = async () => { await store.deleteAnalysis(a.id); await refreshHistory(); refreshStorage(); };
        actions.appendChild(open);
        actions.appendChild(cmp);
        actions.appendChild(del);
        row.appendChild(actions);
        list.appendChild(row);
    }
    host.appendChild(list);

    /* trends */
    const trendable = S.history.filter(a => !a.synthetic).slice(0, 12).reverse();
    if (trendable.length >= 2) {
        host.appendChild(el('div', 'sl-grouphead', 'Trends'));
        const grid = el('div', 'sl-charts');
        for (const id of ['cadence', 'gct', 'verticalOscillation', 'overstride']) {
            const pts = trendable.map(a => {
                const m = a.metrics[id];
                const slot = m && (m.sided ? m.sides.L : m.combined);
                return { value: slot ? slot.value : null, ci95: slot ? slot.ci95 : null };
            }).filter(p => p.value != null);
            if (pts.length < 2) continue;
            const card = el('div', 'sl-chart');
            card.appendChild(el('h4', '', METRIC_BY_ID[id].label));
            card.appendChild(el('p', '', `${pts.length} analyses, oldest first. Shading is the 95% interval.`));
            const c = document.createElement('canvas');
            c.style.height = '120px';
            card.appendChild(c);
            grid.appendChild(card);
            scheduleChart(c, () => drawSparkline(c, pts));
        }
        host.appendChild(grid);
    }
}

function renderCompare() {
    const host = $('sl-pane-compare');
    host.innerHTML = '';
    if (S.compareIds.length < 2) {
        host.appendChild(el('p', 'sl-empty-note',
            'Pick two analyses in the History tab. They have to share a view and a surface: comparing a treadmill side view with an overground rear view compares two different measurements, so it is not offered.'));
        return;
    }
    const [a, b] = S.compareIds.map(id => S.history.find(h => h.id === id));
    if (!a || !b) { host.appendChild(el('p', 'sl-empty-note', 'One of those analyses is no longer stored.')); return; }
    if (a.capture.view !== b.capture.view || a.capture.surface !== b.capture.surface) {
        host.appendChild(el('p', 'sl-empty-note',
            `These are not comparable: ${a.capture.view}/${a.capture.surface} against ${b.capture.view}/${b.capture.surface}.`));
        return;
    }
    host.appendChild(el('p', 'sl-empty-note',
        `${a.label || 'A'} (${fmtDateTime(a.createdAt)}) against ${b.label || 'B'} (${fmtDateTime(b.createdAt)}). `
        + 'A change smaller than the two intervals combined is reported as no measurable change, because that is what it is.'));

    const wrap = el('div', 'sl-tablewrap');
    const t = el('table', 'sl-datatable');
    const head = document.createElement('tr');
    ['Measurement', 'Side', 'Earlier', 'Later', 'Change', 'Direction']
        .forEach(h => head.appendChild(el('th', '', h)));
    t.appendChild(head);
    const [older, newer] = a.createdAt <= b.createdAt ? [a, b] : [b, a];
    /* Score both readings against the SAME band to decide which way a change
       went. Speed comes from the later analysis, because the band that matters
       is the one the runner is being judged against now. */
    const ctx = { speedMs: newer.capture.speedMs, sex: null };

    for (const spec of METRICS) {
        const ma = older.metrics[spec.id], mb = newer.metrics[spec.id];
        if (!ma || !mb) continue;
        const band = bandFor(spec.id, ctx);
        const sides = spec.sided ? [['L', 'left'], ['R', 'right']] : [[null, 'both']];
        for (const [key, sideLabel] of sides) {
            const sa = key ? ma.sides[key] : ma.combined;
            const sb = key ? mb.sides[key] : mb.combined;
            if (!sa || !sb || sa.value == null || sb.value == null) continue;

            const d = sb.value - sa.value;
            const combined = Math.hypot(sa.ci95 || 0, sb.ci95 || 0);
            const measurable = Math.abs(d) > combined;

            /* Direction, from the band rather than from the sign of the change.
               An earlier version colored every significant change green, which
               told a runner whose pelvic drop had doubled that they had
               improved. Without a band there is no better or worse to report,
               and saying nothing is the correct answer. */
            let dirClass = 'same', dirText = '—';
            if (!measurable) {
                dirText = 'within noise';
            } else if (!band) {
                dirClass = 'same';
                dirText = 'no reference band';
            } else {
                const before = scoreValue(sa.value, band);
                const after = scoreValue(sb.value, band);
                if (before == null || after == null) {
                    dirText = 'not scored';
                } else if (after > before + 0.02) {
                    dirClass = 'better'; dirText = 'toward typical';
                } else if (after < before - 0.02) {
                    dirClass = 'worse'; dirText = 'away from typical';
                } else {
                    dirText = 'no change in score';
                }
            }

            const tr = document.createElement('tr');
            tr.appendChild(el('td', '', spec.label));
            tr.appendChild(el('td', '', sideLabel));
            tr.appendChild(el('td', '', fmt(sa.value, spec.decimals)));
            tr.appendChild(el('td', '', fmt(sb.value, spec.decimals)));
            tr.appendChild(el('td', `sl-delta ${measurable ? '' : 'same'}`,
                measurable ? `${d > 0 ? '+' : ''}${fmt(d, spec.decimals)}` : 'no measurable change'));
            tr.appendChild(el('td', `sl-delta ${dirClass}`, dirText));
            t.appendChild(tr);
        }
    }
    wrap.appendChild(t);
    host.appendChild(wrap);
}

async function readShareHash() {
    if (!location.hash.startsWith('#s=')) return;
    try {
        const summary = await store.readShareCode(location.hash.slice(3));
        renderSharedSummary(summary);
        showStage('empty');
        selectPane('findings');
    } catch { /* an unreadable code is not worth an error dialog */ }
}

/** The share code stores confidence as its first letter, to save bytes. */
const CONFIDENCE_BY_LETTER = { l: 'low', m: 'medium', h: 'high', u: 'unavailable' };

function renderSharedSummary(summary) {
    const host = $('sl-pane-findings');
    host.innerHTML = '';
    const box = el('div', 'sl-warnbox');
    box.appendChild(el('i', 'fas fa-link'));
    box.appendChild(el('div', '',
        'Shared summary. The numbers below came from the link, which carries them after the "#" and therefore never reached any server. There is no video and no keypoint data here — only the measurements.'));
    host.appendChild(box);

    /* The capture context travels in the link and used not to be shown, which
       left the reader with a column of numbers and no way to judge them. A
       cadence measured on a 30 fps oblique treadmill clip is not the same
       claim as one measured square-on at 240, and the difference is the whole
       argument of this app. */
    const c = summary.c || {};
    const bits = [];
    if (c.fps) bits.push(`${c.fps} fps`);
    if (c.view) bits.push(c.view);
    if (c.surface) bits.push(c.surface);
    if (c.speed) bits.push(`${convert(c.speed, 'm/s', S.units).value.toFixed(2)} ${fmtUnit(convert(c.speed, 'm/s', S.units).unit)}`);
    if (bits.length) {
        host.appendChild(el('p', 'sl-empty-note', `Captured: ${bits.join(' · ')}.`));
    }

    const wrap = el('div', 'sl-tablewrap');
    const t = el('table', 'sl-datatable');
    const head = document.createElement('tr');
    ['Measurement', 'Side', 'Value', 'Confidence'].forEach(h => head.appendChild(el('th', '', h)));
    t.appendChild(head);
    let shown = 0, lowCount = 0;
    for (const id of Object.keys(summary.m || {})) {
        const spec = METRIC_BY_ID[id];
        const vals = summary.m[id];
        if (!spec || !vals) continue;
        /* A sided metric may have lost one side and kept the other; showing the
           row keyed off the left slot alone dropped those entirely. */
        const slots = spec.sided ? [['left', vals[0]], ['right', vals[1]]] : [['both sides', vals[0]]];
        for (const [sideLabel, slot] of slots) {
            if (!slot || slot[0] == null) continue;
            const conv = convert(slot[0], spec.unit, S.units);
            const conf = CONFIDENCE_BY_LETTER[slot[2]] || slot[2] || 'unavailable';
            const copy = CONFIDENCE_COPY[conf];
            const tr = document.createElement('tr');
            tr.appendChild(el('td', '', spec.label));
            tr.appendChild(el('td', '', sideLabel));
            /* Units, which were missing entirely: "Step time 305" is not a
               measurement, it is a number, and the person receiving the link
               has no other way to find out it is milliseconds. */
            const v = el('td', '', fmt(conv.value, spec.decimals));
            if (slot[1] != null) v.appendChild(el('span', 'sl-unit', ` ± ${fmt(convert(slot[1], spec.unit, S.units).value, spec.decimals)}`));
            v.appendChild(el('span', 'sl-unit', ` ${fmtUnit(conv.unit)}`));
            tr.appendChild(v);
            tr.appendChild(el('td', '', copy ? copy.label.toLowerCase() : conf));
            if (conf === 'low') { tr.classList.add('sl-row-low'); lowCount++; }
            t.appendChild(tr);
            shown++;
        }
    }
    wrap.appendChild(t);
    host.appendChild(wrap);
    if (!shown) {
        host.appendChild(el('p', 'sl-empty-note', 'This link carries no measurements.'));
        return;
    }
    if (lowCount) {
        host.appendChild(el('p', 'sl-empty-note',
            `${lowCount} of these ${shown} readings ${lowCount === 1 ? 'is' : 'are'} at low confidence, which in this app means `
            + `${lowCount === 1 ? 'it was' : 'they were'} not scored and no advice was based on ${lowCount === 1 ? 'it' : 'them'}. `
            + 'Treat those as an indication of magnitude, not a measurement.'));
    }
}

/* ============================================================
   Exports
   ============================================================ */

function wireExports() {
    $('sl-ex-json').addEventListener('click', () => {
        if (!S.result) return;
        const clean = { ...S.result };
        delete clean._internal;
        delete clean.series;
        download(new Blob([JSON.stringify(clean, null, 2)], { type: 'application/json' }),
            `${slug($('sl-name').value)}.stridelab.json`);
    });
    $('sl-ex-csv').addEventListener('click', exportCsv);
    $('sl-ex-print').addEventListener('click', () => window.print());
    wirePrintTheme();
    $('sl-ex-video').addEventListener('click', exportOverlayVideo);
    $('sl-ex-share').addEventListener('click', shareLink);
}

/**
 * Redraw the charts in the light palette while printing.
 *
 * The stylesheet can recolor text for print, but a canvas prints the bitmap
 * it already holds — the charts were drawn against the dark theme and would
 * come out as dark blocks on white paper. `renderResult` reads its colors
 * from the computed style of the viewport, and is already re-entrant because
 * changing units calls it, so switching the theme attribute and re-rendering
 * is enough. The player canvas is deliberately left alone: it is a video
 * frame, and a video frame is meant to look like one.
 */
function wirePrintTheme() {
    let restore = null;
    window.addEventListener('beforeprint', () => {
        if (!S.result || restore !== null) return;
        restore = document.documentElement.getAttribute('data-theme') || '';
        if (restore === 'light') { restore = null; return; }
        document.documentElement.setAttribute('data-theme', 'light');
        chartsDrawSync = true;
        try { renderResult(S.result); }
        catch { /* printing must not throw */ }
        finally { chartsDrawSync = false; }
    });
    window.addEventListener('afterprint', () => {
        if (restore === null) return;
        if (restore) document.documentElement.setAttribute('data-theme', restore);
        else document.documentElement.removeAttribute('data-theme');
        restore = null;
        if (S.result) { try { renderResult(S.result); } catch { /* ignore */ } }
    });
}

function exportCsv() {
    if (!S.result) return;
    const number = value => Number.isFinite(value) ? value : '';
    const rows = [['metric', 'unit', 'side', 'value', 'ci95', 'sd', 'strides', 'confidence', 'note']];
    for (const spec of METRICS) {
        const m = S.result.metrics[spec.id];
        if (!m) continue;
        for (const [key, label] of (m.sided ? [['L', 'left'], ['R', 'right']] : [[null, 'both']])) {
            const s = key ? m.sides[key] : m.combined;
            if (!s) continue;
            rows.push([spec.id, spec.unit, label,
                typeof s.value === 'string' ? s.value : number(s.value), number(s.ci95), number(s.sd),
                number(s.n), s.confidence, (s.note || '').replace(/"/g, "'")]);
        }
    }
    const csv = rows.map(r => r.map(v => `"${String(v)}"`).join(',')).join('\n');
    download(new Blob([csv], { type: 'text/csv' }), `${slug($('sl-name').value)}-metrics.csv`);
}

/**
 * Render the overlay to a WebM by drawing every frame into an offscreen canvas
 * and capturing its stream. Client-side, like everything else.
 */
async function exportOverlayVideo() {
    if (!playerState) return;
    const { series, result, drawn } = playerState;
    const w = 960;
    const h = Math.round(w * series.height / series.width);
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    const theme = playerState.theme;
    const fps = Math.min(60, result.capture.fps);

    const mime = ['video/webm;codecs=vp9', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t));
    if (!mime) { toast('This browser cannot record a video export.'); return; }
    const stream = canvas.captureStream(fps);
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8e6 });
    const chunks = [];
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    const done = new Promise(res => { rec.onstop = res; });

    const video = (!playerState.synthetic && S.videoUrl) ? document.createElement('video') : null;
    if (video) {
        video.src = S.videoUrl; video.muted = true; video.playsInline = true;
        await new Promise(r => { video.onloadedmetadata = r; });
    }

    toast('Rendering the overlay video…');
    const K = CANONICAL.length;
    const angles = anglesFor(result.capture.view);
    const paintFrame = (f) => {
        const xy = new Float64Array(K * 2), vis = new Float64Array(K);
        for (let c = 0; c < K; c++) {
            xy[c * 2] = series.xy[(f * K + c) * 2];
            xy[c * 2 + 1] = series.xy[(f * K + c) * 2 + 1];
            vis[c] = drawn.vis[f * K + c];
        }
        drawOverlay(ctx, { xy, vis, w, h, theme, angles, layers: { skeleton: true, angles: true, trails: false, events: false } });
    };
    const slow = result.capture.slowMotion || 1;
    const endS = series.t[series.n - 1] * slow;

    /* MediaRecorder timestamps by WALL CLOCK, so whatever this loop does slowly
       is what the exported video plays slowly. Seeking the source once per
       frame and waiting for each `seeked` made the export drift: a 2.05 s
       window came out 2.52 s, 23% slow, and someone counting steps in the
       export would get a different cadence from the one in the report. The
       fix is to stop seeking and let the clip PLAY, drawing on each presented
       frame — then wall clock and media time advance together by construction
       and the export is real time because it was recorded in real time. */
    if (video && 'requestVideoFrameCallback' in video) {
        video.currentTime = clipTime(series.t[0], slow);
        video.playbackRate = Math.min(16, slow);
        await new Promise(r => { video.onseeked = r; setTimeout(r, 600); });
        /* Start recording only once there is something to record. Starting
           before the seek captured the blank canvas as lead-in. */
        rec.start();
        await video.play().catch(() => { });
        await new Promise((resolve) => {
            const step = (_now, meta) => {
                if (meta.mediaTime > endS + 1e-3 || video.ended) { resolve(); return; }
                ctx.fillStyle = theme.bg;
                ctx.fillRect(0, 0, w, h);
                try { ctx.drawImage(video, 0, 0, w, h); } catch { /* not ready */ }
                paintFrame(Math.round(indexAtTime(meta.mediaTime / slow, series.t)));
                video.requestVideoFrameCallback(step);
            };
            video.requestVideoFrameCallback(step);
            /* A clip that never presents another frame must not hang the export. */
            setTimeout(resolve, (endS - series.t[0]) * 1000 + 4000);
        });
        video.pause();
    } else {
        /* No source video (the synthetic demo) or no frame callback: pace the
           loop against the clip's own timeline rather than sleeping a fixed
           amount per frame, so a slow paint steals from the next frame's wait
           instead of stretching the whole export. */
        rec.start();
        const t0 = performance.now();
        for (let f = 0; f < series.n; f++) {
            ctx.fillStyle = theme.bg;
            ctx.fillRect(0, 0, w, h);
            if (video) {
                video.currentTime = clipTime(series.t[f], slow);
                await new Promise(r => { video.onseeked = r; setTimeout(r, 60); });
                try { ctx.drawImage(video, 0, 0, w, h); } catch { /* not ready */ }
            }
            paintFrame(f);
            const wait = (series.t[f] - series.t[0]) * 1000 - (performance.now() - t0);
            if (wait > 0) await new Promise(r => setTimeout(r, wait));
        }
    }
    rec.stop();
    await done;
    download(new Blob(chunks, { type: mime }), `${slug($('sl-name').value)}-overlay.webm`);
    toast('Overlay video saved.');
}

/**
 * Share the summary as a link.
 *
 * The link goes ON SCREEN before the clipboard is attempted, and that ordering
 * is the whole fix. `navigator.clipboard.writeText` needs transient user
 * activation, and when it does not have it Chrome does not reject — it leaves
 * the promise pending forever. The previous version awaited it and only then
 * wrote any text, so a stalled copy left the panel open, empty, and silent:
 * the link had been built and the user could neither see nor use it. A catch
 * cannot catch a promise that never settles, so the await is bounded too.
 */
async function shareLink() {
    if (!S.result) return;
    const code = await store.makeShareCode(S.result);
    const url = `${location.origin}${location.pathname}#s=${code}`;
    const note = $('sl-share-note');
    note.hidden = false;
    note.textContent = '';
    if (url.length > 4000) {
        note.textContent = 'The summary is too large for a link. Export the JSON instead.';
        return;
    }

    const field = document.createElement('input');
    field.type = 'text';
    field.readOnly = true;
    field.value = url;
    field.className = 'sl-share-url';
    field.setAttribute('aria-label', 'Shareable link to this summary');
    field.addEventListener('focus', () => field.select());
    note.appendChild(field);
    const status = el('span', 'sl-share-status', 'Copying…');
    note.appendChild(status);
    note.appendChild(el('span', '', 'Everything travels after the "#", which browsers never send to a server — so the numbers reach whoever you send it to and nobody else.'));

    try {
        await withTimeout(navigator.clipboard.writeText(url), 1500);
        status.textContent = 'Copied to the clipboard.';
    } catch {
        status.textContent = 'This browser would not let the page use the clipboard — select the link above and copy it.';
    }
}

/** Reject after `ms` if the promise has not settled. */
function withTimeout(promise, ms) {
    return Promise.race([
        promise,
        new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))
    ]);
}

async function exportBundle() {
    try {
        const blob = await store.exportBundle();
        download(blob, `stride-lab-export.${blob.type.includes('gzip') ? 'json.gz' : 'json'}`);
    } catch {
        toast('Nothing to export yet.');
    }
}

function download(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
}

const slug = (s) => (s || 'analysis').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'analysis';

/* ============================================================
   Misc
   ============================================================ */

async function refreshStorage() {
    const r = await store.storageReport();
    const node = $('sl-storage');
    if (!r) { node.textContent = 'Storage usage is not reported by this browser.'; return; }
    node.textContent = `Using ${fmtBytes(r.usage)} of the ${fmtBytes(r.quota)} this browser allows`
        + `${r.persisted ? ', marked persistent' : '. Not marked persistent, so the browser may clear it'}`
        + `. Videos are kept for the most recent ${store.VIDEO_RETENTION} analyses only.`;
    if (r.fraction > 0.8) toast('Local storage is nearly full. Export and delete older analyses.');
}

function toast(msg) {
    const t = $('sl-toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { t.hidden = true; }, 5200);
}

function debounce(fn, ms) {
    let t;
    return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

/**
 * The empty state is an invitation to act, not decoration: a small running
 * figure traced by the same overlay code the results use, so what the app does
 * is visible before anything is uploaded.
 */
function drawEmptyArt() {
    const canvas = $('sl-empty-canvas');
    if (!canvas) return;
    const g = synthGait({ fps: 60, durationS: 2.4, imageW: 640, imageH: 280, fillFrac: 0.78 });
    const theme = themeFrom(document.querySelector('.sl-app'));
    let f = 0, raf = null;
    const K = CANONICAL.length;

    const draw = () => {
        const r = canvas.getBoundingClientRect();
        if (!r.width) { raf = requestAnimationFrame(draw); return; }
        const ctx = fitCanvas(canvas, r.width, r.height);
        ctx.clearRect(0, 0, r.width, r.height);
        const box = contain(640, 280, r.width, r.height);
        ctx.strokeStyle = theme.line;
        ctx.beginPath();
        ctx.moveTo(box.x, box.y + box.h * 0.955);
        ctx.lineTo(box.x + box.w, box.y + box.h * 0.955);
        ctx.stroke();
        const xy = new Float64Array(K * 2), vis = new Float64Array(K);
        for (let c = 0; c < K; c++) {
            xy[c * 2] = g.series.xy[(f * K + c) * 2];
            xy[c * 2 + 1] = g.series.xy[(f * K + c) * 2 + 1];
            vis[c] = 1;
        }
        ctx.save();
        ctx.translate(box.x, box.y);
        drawOverlay(ctx, { xy, vis, w: box.w, h: box.h, theme, layers: { skeleton: true, angles: false, trails: false, events: false } });
        ctx.restore();
        f = (f + 1) % g.series.n;
        raf = requestAnimationFrame(draw);
    };

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        f = 20;
        const r = canvas.getBoundingClientRect();
        const ctx = fitCanvas(canvas, r.width || 320, r.height || 140);
        const box = contain(640, 280, r.width || 320, r.height || 140);
        const xy = new Float64Array(K * 2), vis = new Float64Array(K).fill(1);
        for (let c = 0; c < K; c++) {
            xy[c * 2] = g.series.xy[(f * K + c) * 2];
            xy[c * 2 + 1] = g.series.xy[(f * K + c) * 2 + 1];
        }
        ctx.save(); ctx.translate(box.x, box.y);
        drawOverlay(ctx, { xy, vis, w: box.w, h: box.h, theme, layers: { skeleton: true } });
        ctx.restore();
        return;
    }
    draw();
    void raf;
    void APP_VERSION;
}
