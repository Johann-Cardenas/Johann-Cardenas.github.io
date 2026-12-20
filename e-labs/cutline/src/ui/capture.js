/* ============================================================
   Cutline — in-app capture: camera (multi-segment, timer, auto-stop,
   teleprompter, ghost overlay, recording speed, grid, level meter,
   camera controls the browser exposes, second camera as PiP),
   voiceover (count-in, monitoring, punch-in at the playhead) and
   text-to-speech (Kokoro-82M in the browser).
   ============================================================ */

import { h, icon, btn, iconBtn, clear, modal, select, slider, toggle, toast } from './dom.js';
import { createClip, mainTrack, clipById } from '../engine/project.js';
import { insertOnMain, placeClip, addTrack } from '../engine/timeline.js';
import { VoiceRecorder } from '../audio/engine.js';
import { resample, mixToMono } from '../engine/dsp.js';

const MIME = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
const pickMime = () => (typeof MediaRecorder !== 'undefined' ? MIME.find((m) => MediaRecorder.isTypeSupported(m)) || '' : '');

/* ---------------- camera ---------------- */

export async function captureDialog(app, opts = {}) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { toast('This browser cannot open the camera.', 'error'); return; }
    const st = { facing: 'user', res: 1080, fps: 30, speed: 1, timer: 0, limit: 60, grid: true, ghost: true, prompter: !!opts.teleprompter, prompterSpeed: 0.35, mirrorPrompter: false, pip: false, segments: [], recording: false };
    const video = h('video.cl-cap__video', { autoplay: true, muted: true, playsinline: true });
    const pipVideo = h('video.cl-cap__pip', { autoplay: true, muted: true, playsinline: true });
    const ghost = h('img.cl-cap__ghost', { alt: '' });
    const grid = h('div.cl-cap__grid');
    const prompter = h('div.cl-cap__prompter', null, h('div.cl-cap__prompter-text', null, app.p.notes.script || 'Write your script in Notes (or here) and it scrolls while you record.'));
    const count = h('div.cl-cap__count');
    const meter = h('div.cl-cap__meter', null, h('span'));
    const clock = h('div.cl-cap__clock', null, '0:00');
    const stage = h('div.cl-cap__stage', null, video, pipVideo, ghost, grid, prompter, count, meter, clock);
    const segList = h('div.cl-cap__segs');
    const ctl = h('div.cl-cap__controls');
    let stream = null, stream2 = null, rec = null, chunks = [], t0 = 0, tick = null, actx = null, analyser = null, raf = 0, scrollY = 0;
    let composite = null; // canvas compositing for PiP

    const open = async () => {
        stop();
        try {
            stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: st.facing, width: { ideal: st.res === 2160 ? 3840 : st.res === 720 ? 1280 : 1920 }, height: { ideal: st.res === 2160 ? 2160 : st.res === 720 ? 720 : 1080 }, frameRate: { ideal: st.fps } },
                audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
            });
        } catch (e) { toast('Camera unavailable: ' + e.message, 'error'); return; }
        video.srcObject = stream;
        video.style.transform = st.facing === 'user' ? 'scaleX(-1)' : '';
        if (st.pip) {
            const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
            const cur = stream.getVideoTracks()[0].getSettings().deviceId;
            const other = devs.find((d) => d.deviceId !== cur);
            if (other) {
                try { stream2 = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: other.deviceId } } }); pipVideo.srcObject = stream2; pipVideo.style.display = 'block'; }
                catch { toast('This device cannot open two cameras at once.', 'warn'); st.pip = false; }
            } else { toast('Only one camera found.', 'warn'); st.pip = false; }
        } else pipVideo.style.display = 'none';
        actx = new AudioContext();
        const src = actx.createMediaStreamSource(stream);
        analyser = actx.createAnalyser(); analyser.fftSize = 1024;
        src.connect(analyser);
        const buf = new Float32Array(1024);
        const loop = () => {
            analyser.getFloatTimeDomainData(buf);
            let pk = 0; for (const v of buf) pk = Math.max(pk, Math.abs(v));
            const db = 20 * Math.log10(Math.max(1e-5, pk));
            meter.firstChild.style.height = Math.max(0, Math.min(100, ((db + 60) / 60) * 100)) + '%';
            meter.firstChild.style.background = db > -3 ? '#ef4444' : db > -12 ? '#f59e0b' : '#22d3d1';
            if (st.recording) {
                const el = (performance.now() - t0) / 1000;
                clock.textContent = `${Math.floor(el / 60)}:${String(Math.floor(el % 60)).padStart(2, '0')}`;
                if (st.prompter) { scrollY += st.prompterSpeed * 1.2; prompter.firstChild.style.transform = `translateY(${-scrollY}px)${st.mirrorPrompter ? ' scaleX(-1)' : ''}`; }
                if (composite) composite.draw();
            }
            raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);
        drawControls();
    };

    function stop() {
        cancelAnimationFrame(raf);
        for (const s of [stream, stream2]) if (s) s.getTracks().forEach((t) => t.stop());
        stream = stream2 = null;
        if (actx) actx.close().catch(() => {});
        actx = null;
    }

    const recordStream = () => {
        if (!st.pip || !stream2) return stream;
        const vs = stream.getVideoTracks()[0].getSettings();
        const W = vs.width || 1280, H = vs.height || 720;
        const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
        const ctx = cv.getContext('2d');
        composite = { draw: () => { ctx.drawImage(video, 0, 0, W, H); const pw = W * 0.3, ph = (pw * (pipVideo.videoHeight || 9)) / (pipVideo.videoWidth || 16); ctx.drawImage(pipVideo, W - pw - W * 0.04, W * 0.04, pw, ph); } };
        const out = cv.captureStream(st.fps);
        stream.getAudioTracks().forEach((t) => out.addTrack(t));
        return out;
    };

    const startRec = async () => {
        if (st.timer) {
            for (let k = st.timer; k > 0; k--) { count.textContent = k; count.style.display = 'flex'; await new Promise((r) => setTimeout(r, 1000)); }
            count.style.display = 'none';
        }
        chunks = [];
        const mime = pickMime();
        rec = new MediaRecorder(recordStream(), mime ? { mimeType: mime, videoBitsPerSecond: 12e6 } : {});
        rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
        rec.onstop = () => {
            composite = null;
            const blob = new Blob(chunks, { type: rec.mimeType || 'video/webm' });
            const seg = { blob, dur: (performance.now() - t0) / 1000, speed: st.speed, url: URL.createObjectURL(blob) };
            st.segments.push(seg);
            // ghost: last frame of this segment
            try { const c = document.createElement('canvas'); c.width = video.videoWidth; c.height = video.videoHeight; c.getContext('2d').drawImage(video, 0, 0); ghost.src = c.toDataURL('image/jpeg', 0.6); } catch { /* */ }
            st.recording = false;
            drawSegs(); drawControls();
        };
        rec.start(500);
        t0 = performance.now();
        st.recording = true;
        scrollY = 0;
        if (st.limit) tick = setTimeout(() => { if (rec && rec.state === 'recording') rec.stop(); }, st.limit * 1000);
        drawControls();
    };
    const stopRec = () => { clearTimeout(tick); if (rec && rec.state === 'recording') rec.stop(); };

    const drawSegs = () => {
        clear(segList).append(...st.segments.map((s, i) => h('div.cl-cap__seg', null, h('span', null, `${i + 1}`), h('span', null, `${s.dur.toFixed(1)} s${s.speed !== 1 ? ` @${s.speed}x` : ''}`),
            iconBtn('trash-alt', 'Delete this segment', () => { URL.revokeObjectURL(s.url); st.segments.splice(i, 1); drawSegs(); drawControls(); }))));
    };

    const applyTrack = async (key, value) => {
        const t = stream && stream.getVideoTracks()[0];
        if (!t) return;
        try { await t.applyConstraints({ advanced: [{ [key]: value }] }); } catch (e) { toast(`${key}: ${e.message}`, 'warn'); }
    };

    const drawControls = () => {
        const t = stream && stream.getVideoTracks()[0];
        const caps = t && t.getCapabilities ? t.getCapabilities() : {};
        const sets = t && t.getSettings ? t.getSettings() : {};
        const pro = [];
        const rangeCtl = (key, label, unit = '') => caps[key] && caps[key].max !== undefined ? slider({ label, min: caps[key].min, max: caps[key].max, step: caps[key].step || (caps[key].max - caps[key].min) / 100, value: sets[key] ?? caps[key].min, unit, onInput: (v, f) => { if (f) applyTrack(key, v); } }) : null;
        if (caps.exposureMode && caps.exposureMode.includes('manual')) pro.push(select(caps.exposureMode.map((m) => [m, `Exposure: ${m}`]), sets.exposureMode, (v) => applyTrack('exposureMode', v)));
        pro.push(rangeCtl('exposureCompensation', 'Exposure comp.', 'EV'), rangeCtl('exposureTime', 'Shutter', '100µs'), rangeCtl('iso', 'ISO'));
        if (caps.whiteBalanceMode) pro.push(select(caps.whiteBalanceMode.map((m) => [m, `White balance: ${m}`]), sets.whiteBalanceMode, (v) => applyTrack('whiteBalanceMode', v)));
        pro.push(rangeCtl('colorTemperature', 'Colour temp.', 'K'));
        if (caps.focusMode) pro.push(select(caps.focusMode.map((m) => [m, `Focus: ${m}`]), sets.focusMode, (v) => applyTrack('focusMode', v)));
        pro.push(rangeCtl('focusDistance', 'Focus distance'), rangeCtl('zoom', 'Zoom', 'x'));
        if (caps.torch) pro.push(toggle('Torch', !!sets.torch, (on) => applyTrack('torch', on)));
        const proList = pro.filter(Boolean);
        clear(ctl).append(
            h('div.cl-row', null,
                st.recording ? btn('Stop', stopRec, { icon: 'stop', primary: true, cls: 'cl-btn--rec' }) : btn(st.segments.length ? 'Record next segment' : 'Record', startRec, { icon: 'circle', primary: true, cls: 'cl-btn--rec', disabled: !stream }),
                btn('Flip camera', () => { st.facing = st.facing === 'user' ? 'environment' : 'user'; open(); }, { icon: 'sync-alt', disabled: st.recording }),
                btn(`Use ${st.segments.length} segment${st.segments.length === 1 ? '' : 's'}`, () => finish(), { icon: 'check', disabled: !st.segments.length || st.recording })),
            h('div.cl-cap__opts', null,
                select([[0, 'No timer'], [3, '3 s timer'], [5, '5 s timer'], [10, '10 s timer']], st.timer, (v) => { st.timer = +v; }),
                select([[15, 'Stop at 15 s'], [30, 'Stop at 30 s'], [60, 'Stop at 60 s'], [180, 'Stop at 3 min'], [600, 'Stop at 10 min'], [0, 'No limit']], st.limit, (v) => { st.limit = +v; }),
                select([[0.3, '0.3x'], [0.5, '0.5x'], [1, '1x speed'], [2, '2x'], [3, '3x']], st.speed, (v) => { st.speed = +v; }, { title: 'Recording speed: the segment plays back at this speed' }),
                select([[720, '720p'], [1080, '1080p'], [2160, '4K']], st.res, (v) => { st.res = +v; open(); }, { title: 'Resolution (if the camera supports it)' }),
                select([[24, '24 fps'], [30, '30 fps'], [60, '60 fps'], [120, '120 fps']], st.fps, (v) => { st.fps = +v; open(); }, { title: 'Frame rate (if the camera supports it)' }),
                toggle('Grid', st.grid, (on) => { st.grid = on; grid.style.display = on ? 'block' : 'none'; }),
                toggle('Ghost', st.ghost, (on) => { st.ghost = on; ghost.style.display = on ? 'block' : 'none'; }, { title: 'Show the last frame of the previous segment, to line up transition shots' }),
                toggle('Teleprompter', st.prompter, (on) => { st.prompter = on; prompter.style.display = on ? 'block' : 'none'; }),
                toggle('Second camera (PiP)', st.pip, (on) => { st.pip = on; open(); }, { title: 'Records the other camera as a picture-in-picture, where the device allows two cameras at once' })),
            st.prompter ? h('div.cl-cap__opts', null,
                slider({ label: 'Scroll speed', min: 0.05, max: 1.5, value: st.prompterSpeed, onInput: (v) => { st.prompterSpeed = v; } }),
                toggle('Mirror text', st.mirrorPrompter, (on) => { st.mirrorPrompter = on; })) : null,
            proList.length ? h('details.cl-sec', null, h('summary.cl-sec__head', null, 'Camera controls'), h('div.cl-sec__body', null, proList, h('p.cl-note', null, 'Only the controls this camera and browser expose appear here. Log and HDR capture are not available to web pages.'))) : h('p.cl-note', null, 'This camera exposes no manual controls to the browser (common on desktop webcams and iOS).'),
            h('p.cl-note', null, `${sets.width || '?'}x${sets.height || '?'} @ ${sets.frameRate ? Math.round(sets.frameRate) : '?'} fps, recording as ${pickMime() || 'browser default'}.`));
        grid.style.display = st.grid ? 'block' : 'none';
        ghost.style.display = st.ghost && ghost.src ? 'block' : 'none';
        prompter.style.display = st.prompter ? 'block' : 'none';
    };

    const finish = async () => {
        const segs = st.segments.slice();
        m.close();
        let k = 0;
        for (const s of segs) {
            k++;
            const ext = s.blob.type.includes('mp4') ? 'mp4' : 'webm';
            const file = new File([s.blob], `Recording ${new Date().toLocaleTimeString().replace(/:/g, '.')} ${k}.${ext}`, { type: s.blob.type });
            const [mm] = await app.importFiles([file], { place: false });
            if (!mm || !mm.id) continue;
            app.commit('Add recording', (q) => {
                const c = app.clipForMedia(mm);
                if (s.speed !== 1) { c.speed.value = s.speed; c.duration = (c.out - c.in) / s.speed; }
                insertOnMain(q, [c], Infinity);
            });
            URL.revokeObjectURL(s.url);
        }
    };

    const m = modal('Record', h('div.cl-cap', null, stage, h('div.cl-cap__side', null, ctl, segList)), { wide: true, onClose: () => { stopRec(); stop(); } });
    await open();
}

/* ---------------- voiceover ---------------- */

export async function voiceoverDialog(app) {
    const rec = new VoiceRecorder(app.audio);
    try { await rec.open(); } catch (e) { toast('Microphone unavailable: ' + e.message, 'error'); return; }
    const st = { countIn: true, monitor: false, playAlong: true, recording: false, T0: app.T };
    const meter = h('div.cl-vo__meter', null, h('span'));
    const status = h('p.cl-note', null, `Punch in at ${app.T.toFixed(2)} s on a voice track.`);
    let raf = 0;
    const loop = () => { const l = rec.level(); meter.firstChild.style.width = Math.min(100, Math.max(0, ((20 * Math.log10(Math.max(1e-5, l)) + 60) / 60) * 100)) + '%'; raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    const go = h('div.cl-row');
    const draw = () => clear(go).append(st.recording
        ? btn('Stop', async () => {
            const blob = await rec.stop();
            st.recording = false;
            if (st.playAlong) app.pause();
            cancelAnimationFrame(raf); rec.close(); m.close();
            const file = new File([blob], `Voiceover ${new Date().toLocaleTimeString().replace(/:/g, '.')}.${blob.type.includes('mp4') ? 'm4a' : 'webm'}`, { type: blob.type });
            const [mm] = await app.importFiles([file], { place: false });
            if (!mm || !mm.id) return;
            app.commit('Voiceover', (q) => {
                let tr = q.tracks.find((t) => t.kind === 'audio' && t.role === 'voice');
                if (!tr) { tr = addTrack(q, 'audio', 'Voice'); tr.role = 'voice'; }
                const c = createClip('audio', { mediaId: mm.id, in: 0, out: mm.duration, duration: mm.duration, label: 'Voiceover' });
                placeClip(q, c, st.T0, tr.id);
            });
        }, { icon: 'stop', primary: true, cls: 'cl-btn--rec' })
        : btn('Record', async () => {
            st.T0 = app.T;
            if (st.countIn) { status.textContent = 'Count-in…'; await rec.countIn(3, 100); }
            rec.start();
            if (st.playAlong) app.play();
            st.recording = true; status.textContent = 'Recording… the edit plays along so you can time your voice.';
            draw();
        }, { icon: 'microphone', primary: true, cls: 'cl-btn--rec' }));
    draw();
    const m = modal('Voiceover', h('div.cl-vo', null, meter, status,
        toggle('Count-in (3 clicks)', st.countIn, (on) => { st.countIn = on; }),
        toggle('Play the edit while recording', st.playAlong, (on) => { st.playAlong = on; }, { title: 'Use headphones so the playback is not recorded' }),
        toggle('Monitor the microphone', st.monitor, (on) => { st.monitor = on; rec.setMonitor(on); }, { title: 'Headphones only: on speakers this feeds back' }),
        go), { onClose: () => { cancelAnimationFrame(raf); if (st.recording) rec.stop().catch(() => {}); rec.close(); } });
}

/* ---------------- text to speech (Kokoro) ---------------- */

const KOKORO = 'https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/+esm';
const MODEL = 'onnx-community/Kokoro-82M-v1.0-ONNX';
const VOICES = [['af_heart', 'Heart (US, female)'], ['af_bella', 'Bella (US, female)'], ['af_nicole', 'Nicole (US, female, soft)'], ['af_sarah', 'Sarah (US, female)'], ['am_michael', 'Michael (US, male)'], ['am_fenrir', 'Fenrir (US, male)'], ['am_puck', 'Puck (US, male)'], ['bf_emma', 'Emma (UK, female)'], ['bf_isabella', 'Isabella (UK, female)'], ['bm_george', 'George (UK, male)'], ['bm_fable', 'Fable (UK, male)']];
let ttsP = null;

async function loadTTS(onProgress) {
    if (ttsP) return ttsP;
    ttsP = (async () => {
        const { KokoroTTS } = await import(/* @vite-ignore */ KOKORO);
        const webgpu = !!navigator.gpu;
        try { return await KokoroTTS.from_pretrained(MODEL, { dtype: webgpu ? 'fp32' : 'q8', device: webgpu ? 'webgpu' : 'wasm', progress_callback: onProgress }); }
        catch { return KokoroTTS.from_pretrained(MODEL, { dtype: 'q8', device: 'wasm', progress_callback: onProgress }); }
    })();
    ttsP.catch(() => { ttsP = null; });
    return ttsP;
}

export function ttsDialog(app, clipId) {
    const c = clipId ? clipById(app.p, clipId) : app.primary();
    const ta = h('textarea.cl-input', { rows: 4 });
    ta.value = c && c.text ? c.text.content : '';
    const st = { voice: 'af_heart', speed: 1 };
    const status = h('p.cl-note', null, 'Kokoro-82M (Apache-2.0) runs in this browser through transformers.js. The model downloads once (about 90 MB). English voices only.');
    modal('Text to speech', h('div.cl-form', null, h('label', null, 'Text'), ta,
        h('label', null, 'Voice'), select(VOICES, st.voice, (v) => { st.voice = v; }),
        slider({ label: 'Speed', min: 0.6, max: 1.6, value: 1, unit: 'x', onInput: (v) => { st.speed = v; } }), status), {
        actions: [{ label: 'Cancel', onClick: () => {} }, {
            label: 'Generate', primary: true, close: false, onClick: (close) => {
                (async () => {
                    const text = ta.value.trim();
                    if (!text) return;
                    try {
                        status.textContent = 'Loading the voice model…';
                        const tts = await loadTTS((e) => { if (e && e.status === 'progress' && e.total) status.textContent = `Downloading ${e.file}: ${Math.round((e.loaded / e.total) * 100)}%`; });
                        status.textContent = 'Speaking…';
                        const out = await tts.generate(text, { voice: st.voice, speed: st.speed });
                        const pcm = out.audio || out.data;
                        const sr = out.sampling_rate || 24000;
                        const up = resample(pcm, sr, 48000, 8);
                        const m = await app.lib.addGeneratedAudio([up, Float32Array.from(up)], 48000, `TTS: ${text.slice(0, 30)}`, { source: 'generated', commercial: true, note: `Kokoro-82M voice ${st.voice}` });
                        app.commit('Text to speech', (q) => {
                            q.media[m.id] = m;
                            let tr = q.tracks.find((t) => t.kind === 'audio' && t.role === 'voice');
                            if (!tr) { tr = addTrack(q, 'audio', 'Voice'); tr.role = 'voice'; }
                            placeClip(q, createClip('audio', { mediaId: m.id, in: 0, out: m.duration, duration: m.duration, label: 'Text to speech' }), c ? c.start : app.T, tr.id);
                        });
                        app.emit('media');
                        close();
                    } catch (e) { console.error(e); status.textContent = 'Text to speech failed: ' + e.message; }
                })();
                return false;
            }
        }]
    });
}
