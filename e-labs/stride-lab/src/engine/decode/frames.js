/* ============================================================
   Stride Lab — Stage B. Frame extraction.

   Two paths, and the difference between them is recorded in the
   analysis metadata rather than hidden:

     1. WebCodecs VideoDecoder over the sample table from mp4.js.
        Exact presentation timestamps, decodes far faster than real
        time, and never seeks.

     2. <video> + requestVideoFrameCallback, using metadata.mediaTime
        as the timestamp and metadata.presentedFrames to notice
        dropped frames. Used for WebM, fragmented MP4, or any browser
        without WebCodecs. Marked `timingConfidence: 'reduced'`.

   What is NOT trusted, on purpose: a bare currentTime seek. The
   specification does not guarantee a frame-accurate one, and every
   timing metric in this app is a difference between two frame
   timestamps. Path 2 does seek, for frames playback skipped, and
   checks each picture it gets: by the time the browser reports for
   it, or by its pixels where that time is only an echo (D69).

   Frames are streamed, never accumulated. A 6 s clip at 240 fps is
   1440 decoded frames; holding them would exhaust a phone long
   before the analysis finished. Each frame is handed to the caller,
   then closed.
   ============================================================ */

import { parseMp4, measuredFps, displaySize } from './mp4.js';
import { filmedFps, slowMotionFactor } from './clipmeta.js';

/**
 * @typedef {Object} Frame
 * @property {VideoFrame|ImageBitmap} image  the caller MUST close() it
 * @property {number} timestampUs
 * @property {number} index
 * @property {number} rotationDeg  turn still to apply; 0 when the browser already did
 * @property {boolean} mirrored
 */

export const DEFAULT_LONG_SIDE = 640;

/** Decoded frames held plus samples queued. A phone's or a laptop's hardware
 * decoder owns about ten output frames; hold them all and it stops for good. */
const MAX_AHEAD = 4;
/** A decoder with work queued that shows nothing for this long has stopped. */
const STALL_MS = 8000;

/**
 * Probe a file: what is in it, and which decode path will be used.
 * Cheap — reads the sample table only, decodes nothing.
 */
export async function probe(file) {
    const supported = typeof VideoDecoder !== 'undefined';
    let head;
    try {
        head = await file.arrayBuffer();
    } catch {
        return { path: 'video-element', reason: 'unreadable', timingConfidence: 'reduced' };
    }
    /* Phones put an edit list in nearly every clip: a few milliseconds of
       lead-in to hide the B-frame delay, or a trim made in the photo app. */
    const parsed = parseMp4(head, { simpleEdits: true });
    if (!parsed.ok) {
        return { path: 'video-element', reason: parsed.reason, timingConfidence: 'reduced' };
    }
    const track = parsed.track;
    const samples = playerTimes(track);
    const shown = samples.filter(s => s.shown);
    const fps = measuredFps(track);
    /* Display orientation, not coded orientation. A phone recording in portrait
       stores landscape pixels plus a quarter-turn in the display matrix; the
       decoder hands back the landscape pixels and knows nothing about the
       matrix, so the size the user recognizes is this one. */
    const display = displaySize(track);
    const about = {
        fps,
        frameCount: shown.length,
        width: display.width,
        height: display.height,
        durationS: shown.reduce((end, s) => Math.max(end, s.pts + s.dur), 0),
        slowMotion: slowMotionFactor(filmedFps(head), fps)
    };
    /* a clip that has to be played still says when each of its frames is */
    const fallback = reason => ({ path: 'video-element', reason, timingConfidence: 'reduced', samples, ...about });
    if (!supported) return fallback('no-webcodecs');

    /* Hardware first, software if the hardware will not take it: a laptop may
       decode 10-bit HEVC from an iPhone one way and not the other. */
    const base = {
        codec: track.codec,
        codedWidth: Math.round(track.width),
        codedHeight: Math.round(track.height),
        description: track.description || undefined
    };
    const configs = [];
    for (const extra of [{}, { hardwareAcceleration: 'prefer-software' }]) {
        try {
            if ((await VideoDecoder.isConfigSupported({ ...base, ...extra })).supported) configs.push({ ...base, ...extra });
        } catch { /* not this one */ }
    }
    if (!configs.length || !shown.length) return fallback('codec-unsupported');

    return {
        path: 'webcodecs',
        timingConfidence: 'full',
        track, samples, configs,
        buffer: head,
        ...about,
        codedWidth: track.width,
        codedHeight: track.height,
        rotationDeg: track.rotationDeg,
        mirrored: track.mirrored
    };
}

/**
 * Samples in decode order with the time a player shows them at. An edit moves
 * time zero to its start; without one, zero is the earliest frame. The overlay
 * is drawn against a <video>, so these must be the <video>'s own times: off by
 * the B-frame delay, the skeleton trails the runner by two frames.
 */
export function playerTimes(track) {
    const ts = track.timescale, edit = track.edit;
    let zero = Infinity;
    if (edit) zero = edit.mediaTime;
    else for (const s of track.samples) zero = Math.min(zero, s.cts);
    const lead = edit ? edit.delay || 0 : 0;
    const end = edit && edit.duration > 0 ? lead + edit.duration : Infinity;
    return track.samples.map((s, i) => {
        const pts = (s.cts - zero) / ts + lead, dur = s.duration / ts;
        return { i, sync: s.sync, offset: s.offset, size: s.size, pts, dur, shown: pts >= lead - 1e-6 && pts < end - 1e-6 };
    });
}

/**
 * Which samples a time window needs. Samples lie in DECODE order and B-frames
 * put that out of step with time, so the first and last wanted frames are found
 * by time and the decode range is drawn around them.
 */
export function decodeRange(samples, startS, endS) {
    const wanted = samples.filter(s => s.shown && s.pts >= startS - 1e-6 && s.pts <= endS + 1e-6);
    if (!wanted.length) return { from: 0, to: -1, wanted };
    let from = Infinity, to = -1, earliest = Infinity;
    for (const s of wanted) { from = Math.min(from, s.i); to = Math.max(to, s.i); earliest = Math.min(earliest, s.pts); }
    /* back to a sync sample that is at or before the first wanted frame in
       both orders: frames shown before a sync sample but stored after it still
       need the group before */
    while (from > 0 && !(samples[from].sync && samples[from].pts <= earliest + 1e-6)) from--;
    return { from, to, wanted };
}

/**
 * Stream frames. `onFrame` is awaited, so the caller controls back-pressure:
 * the decoder is not allowed to run ahead of the pose estimator and pile up
 * decoded frames in memory.
 *
 * @param {Blob} file
 * @param {Object} opts
 * @param {number} [opts.startS]
 * @param {number} [opts.endS]
 * @param {number} [opts.maxFrames]
 * @param {(f: Frame) => Promise<void>|void} opts.onFrame
 * @param {(done:number, total:number) => void} [opts.onProgress]
 * @param {() => boolean} [opts.canceled]
 */
export async function extractFrames(file, opts) {
    const info = opts.probe || await probe(file);
    return info.path === 'webcodecs'
        ? decodeWithWebCodecs(file, info, opts)
        : decodeWithVideoElement(file, { ...opts, times: frameTimes(info.samples) });
}

/** When each shown frame is due, seconds, in order; empty when the file did not say. */
function frameTimes(samples) {
    const out = [];
    for (const t of (samples || []).filter(s => s.shown).map(s => s.pts).sort((a, b) => a - b)) {
        if (!out.length || t - out[out.length - 1] > 1e-4) out.push(t);
    }
    return out;
}

async function decodeWithWebCodecs(file, info, opts) {
    const startS = opts.startS ?? 0, endS = opts.endS ?? Infinity;
    const range = decodeRange(info.samples, startS, endS);
    /* two frames stored at one instant are one frame */
    const total = Math.min(new Set(range.wanted.map(s => Math.round(s.pts * 1e6))).size, opts.maxFrames ?? Infinity);
    const state = { emitted: 0, lastPts: -Infinity, total, restarts: 0 };
    const out = {
        frames: 0, dropped: 0, path: 'webcodecs', timingConfidence: 'full',
        rotationDeg: info.rotationDeg, mirrored: info.mirrored, restarts: 0
    };

    /* A decoder can stop halfway: a driver reset, or the browser taking it back
       for another tab. Start again from the sync sample before the next frame,
       then in software, and only then give the rest to the <video> player. */
    const attempts = [...info.configs.slice(0, 1), ...info.configs];
    for (let a = 0; a < attempts.length; a++) {
        try {
            await decodeRun(info, attempts[a], opts, startS, endS, state);
            break;
        } catch (error) {
            if (error.consumer) throw error.cause;
            out.restarts = ++state.restarts;
            if (a < attempts.length - 1) continue;
            if (typeof document === 'undefined') throw error;
            const rest = await decodeWithVideoElement(file, {
                ...opts, times: frameTimes(info.samples),
                startS: Number.isFinite(state.lastPts) ? state.lastPts + 1e-4 : opts.startS,
                maxFrames: total - state.emitted, firstIndex: state.emitted
            });
            return { ...out, ...rest, frames: state.emitted + rest.frames, path: state.emitted ? 'mixed' : 'video-element',
                rotationDeg: info.rotationDeg, mirrored: info.mirrored };
        }
    }
    out.frames = state.emitted;
    const canceled = opts.canceled && opts.canceled();
    if (!canceled) out.dropped = total - state.emitted;
    if (out.dropped > 0) out.sourceFps = info.fps;
    return out;
}

async function decodeRun(info, config, opts, startS, endS, state) {
    const bytes = new Uint8Array(info.buffer);
    const { from, to } = decodeRange(info.samples, Math.max(startS, state.lastPts + 1e-5), endS);
    const exact = new Map();     // the decoder's whole microseconds -> the file's own time
    const held = [];
    let failure = null, wake = () => { }, lastOutput = performance.now();
    const decoder = new VideoDecoder({
        output: frame => { held.push(frame); lastOutput = performance.now(); wake(); },
        error: e => { failure = e; wake(); }
    });
    decoder.ondequeue = () => wake();
    const stop = () => !!(opts.canceled && opts.canceled()) || state.emitted >= state.total;
    /* Events do the waking. The timer only bounds a wait whose event never
       comes; browsers slow timers in a hidden tab, so nothing may pace on it. */
    const event = ms => new Promise(resolve => {
        const timer = setTimeout(resolve, ms);
        wake = () => { clearTimeout(timer); resolve(); };
    });
    const show = async () => {
        while (held.length && !stop()) {
            const frame = held.shift();
            const sample = exact.get(frame.timestamp);
            exact.delete(frame.timestamp);
            try {
                if (!sample || !sample.shown || sample.pts < startS - 1e-6 || sample.pts > endS + 1e-6
                    || sample.pts <= state.lastPts) continue;
                try {
                    await opts.onFrame({
                        image: frame, timestampUs: sample.pts * 1e6, index: state.emitted,
                        rotationDeg: info.rotationDeg || 0, mirrored: !!info.mirrored
                    });
                } catch (cause) { throw Object.assign(new Error('frame consumer failed'), { consumer: true, cause }); }
                state.emitted++;
                state.lastPts = sample.pts;
                if (opts.onProgress) opts.onProgress(state.emitted, state.total);
            } finally {
                /* the consumer may already have closed it; closing twice is
                   harmless, leaking is not */
                try { frame.close(); } catch { /* already closed */ }
                lastOutput = performance.now();   // time spent in the consumer is not a stall
            }
        }
    };
    try {
        decoder.configure(config);
        let next = from, flushed = null, done = false;
        while (!stop()) {
            if (failure) throw failure;
            while (next <= to && held.length + decoder.decodeQueueSize < MAX_AHEAD) {
                const s = info.samples[next++], timestamp = Math.round(s.pts * 1e6);
                if (!decoder.decodeQueueSize) lastOutput = performance.now();
                exact.set(timestamp, s);
                decoder.decode(new EncodedVideoChunk({
                    type: s.sync ? 'key' : 'delta', timestamp,
                    duration: Math.round(s.dur * 1e6),
                    data: bytes.subarray(s.offset, s.offset + s.size)
                }));
            }
            if (next > to && !flushed) {
                flushed = decoder.flush().then(() => { done = true; wake(); }, e => { failure = failure || e; wake(); });
            }
            if (held.length) { await show(); continue; }
            if (done) break;
            await event(250);
            if (!held.length && !done && !failure && (decoder.decodeQueueSize > 0 || flushed) && performance.now() - lastOutput > STALL_MS) {
                throw new Error('The video decoder stopped.');
            }
        }
    } finally {
        for (const f of held) f.close();
        if (decoder.state !== 'closed') decoder.close();
    }
}

/** Resolves when a seek has landed, or after a moment if the browser never says so. */
function seeked(video) {
    return new Promise(res => {
        const done = () => { clearTimeout(timer); video.removeEventListener('seeked', done); res(); };
        const timer = setTimeout(done, 1500);
        video.addEventListener('seeked', done);
    });
}

/** Show the frame at a time and return the time of the picture actually shown. */
function showFrameAt(video, t) {
    return new Promise(res => {
        const id = video.requestVideoFrameCallback((_now, meta) => { clearTimeout(timer); res(meta.mediaTime); });
        const timer = setTimeout(() => { video.cancelVideoFrameCallback?.(id); res(NaN); }, 800);
        video.currentTime = t;
    });
}

/** The time of the picture on show now, where the browser can say; NaN elsewhere. */
function pictureTime(video) {
    if (typeof VideoFrame === 'undefined') return NaN;
    try {
        const frame = new VideoFrame(video), t = frame.timestamp / 1e6;
        frame.close();
        return t;
    } catch { return NaN; }
}

/**
 * Fallback: play the clip and take a callback per presented frame.
 * `mediaTime` is a real presentation timestamp, so this is materially better
 * than seeking — but it runs at playback speed and the browser may drop
 * frames under load, which `presentedFrames` lets us detect and report.
 */
async function decodeWithVideoElement(file, opts) {
    if (typeof document === 'undefined') {
        throw new Error('no-video-element');   /* worker context without WebCodecs */
    }
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.src = url;
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    let callback;
    try {

        await new Promise((res, rej) => {
            video.onloadedmetadata = res;
            video.onerror = () => rej(new Error('video-load-failed'));
        });

        if (!('requestVideoFrameCallback' in video)) {
            URL.revokeObjectURL(url);
            throw new Error('no-frame-callback');
        }

        const startS = opts.startS ?? 0;
        const endS = opts.endS ?? video.duration;
        const total = opts.maxFrames ?? Infinity;

        /* Does the time reported after a seek belong to the picture, or is it the
           time that was asked for? Chrome gives the frame's own. Firefox moves
           the frame's time to the seek target, so two targets inside one frame
           come back as two times, and a search that trusts them finds a new
           frame wherever it looks: the 30 fps demo came out as 480 (D69). */
        let sought = startS, echoes = true;
        const seekTo = async t => {
            sought = t;
            const said = await showFrameAt(video, t), on = echoes ? NaN : pictureTime(video);
            return Number.isFinite(on) ? on : said;
        };
        const echoed = async t => Math.abs(await seekTo(t) - t) < 1e-4 && Math.abs(await seekTo(t + 0.0007) - t - 0.0007) < 1e-4;
        video.currentTime = startS;
        await seeked(video);
        const saidStart = await seekTo(startS + 0.0005);      // may still name the frame shown on loading
        echoes = await echoed(startS + 0.0011);

        /* Where times are echoed, start a little early: the first frame after a
           seek carries the seek's time, and only the ones played after it their own. */
        sought = echoes ? Math.max(0, startS - 0.2) : startS;
        video.currentTime = sought;
        await seeked(video);

        let emitted = 0, dropped = 0, lastPresented = 0;
        // Firefox can expose coded, unrotated pixels through
        // createImageBitmap(video), despite upright videoWidth/videoHeight.
        // Canvas video drawing follows the display transform consistently.
        const copy = typeof OffscreenCanvas !== 'undefined'
            ? new OffscreenCanvas(video.videoWidth, video.videoHeight) : document.createElement('canvas');
        copy.width = video.videoWidth; copy.height = video.videoHeight;
        const copyContext = copy.getContext('2d', { alpha: false });
        const grab = () => { copyContext.drawImage(video, 0, 0, copy.width, copy.height); return createImageBitmap(copy); };
        /* One frame always draws the same pixels, and two frames of a filmed
           clip never do: that tells frames apart where times cannot. */
        const small = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(48, 48) : Object.assign(document.createElement('canvas'), { width: 48, height: 48 });
        const smallContext = small.getContext('2d', { alpha: false, willReadFrequently: true });
        const signature = () => {
            smallContext.drawImage(video, 0, 0, 48, 48);
            const px = smallContext.getImageData(0, 0, 48, 48).data;
            let h = 5381;
            for (let i = 0; i < px.length; i++) h = (Math.imul(h, 33) ^ px[i]) >>> 0;
            return h;
        };
        let firstMediaTime = null, lastMediaTime = null, closest = Infinity, checked = 0;
        /* Last frame time seen, wanted or not. Playback often names its first
           frame late, so where the start is certain the search begins there. */
        let before = opts.times && opts.times.length > 1 || !echoes && Number.isFinite(saidStart) ? startS - 1e-3 : null;
        let picture = null;                    // what `before` looks like, where that is needed
        let known = opts.times && opts.times.length > 1 ? opts.times : null;
        let resolveDone, completed = false, busy = false, decodeError = null;
        const done = new Promise(res => { resolveDone = res; });
        const finish = error => {
            if (completed) return;
            completed = true;
            decodeError = error || null;
            resolveDone();
        };
        video.onerror = () => finish(new Error('video-playback-failed'));
        /* playback can end with the last frames never named */
        video.onended = async () => {
            if (busy) return;                  // the frame in hand is finished first
            try { if (known && before != null) await fetchKnown(before, Infinity); finish(); }
            catch (error) { finish(error); }
        };

        const wanted = t => t >= startS - 1e-6 && t <= endS + 1e-6;
        const emit = async (bmp, mediaTime) => {
            const index = (opts.firstIndex || 0) + emitted++;
            if (firstMediaTime == null) firstMediaTime = mediaTime;
            else closest = Math.min(closest, mediaTime - lastMediaTime);
            lastMediaTime = mediaTime;
            try {
                await opts.onFrame({ image: bmp, timestampUs: mediaTime * 1e6, index, rotationDeg: 0, mirrored: false });
            } finally {
                try { bmp.close(); } catch { /* already closed */ }
            }
            if (opts.onProgress) opts.onProgress(emitted, Number.isFinite(total) ? total : 0);
        };
        const stopped = () => {
            if (opts.canceled && opts.canceled()) finish();
            return completed || emitted >= total;
        };
        /* The frames between two frames, in order, from the file's own times. */
        const fetchKnown = async (from, to) => {
            for (let i = 0; i < known.length; i++) {
                const t = known[i];
                if (t <= from + 1e-4 || t >= to - 1e-4 || !wanted(t)) continue;
                if (stopped()) return;
                const lasts = Math.min(1 / 30, (known[i + 1] ?? t + 1 / 60) - t);
                let right = false;
                for (const part of [0.4, 0.7, 0.2]) {
                    const shown = await seekTo(t + part * lasts);
                    if ((right = echoes || Math.abs(shown - t) < 2e-3)) break;
                }
                if (right) await emit(await grab(), t); else dropped++;
            }
        };
        /* The same, told apart by their pictures. The first gaps are looked into
           at eight places to learn how many frames they hold; later ones are
           divided by the closest two frames seen. */
        const fetchByPicture = async (from, to) => {
            const gap = to - from;
            let parts = Math.min(64, Math.round(gap / closest)), last = picture;
            if (last == null) {
                await seekTo(from + Math.min(0.001, 0.1 * gap));
                last = signature();
            }
            if (checked < 4) {
                checked++;
                let seen = last; parts = 1;
                for (let j = 0; j < 8; j++) {
                    if (stopped()) return;
                    await seekTo(from + gap * (j + 0.5) / 8);
                    const next = signature();
                    if (next !== seen) { parts++; seen = next; }
                }
            }
            for (let k = 1; k < parts; k++) {
                if (stopped()) return;
                const t = from + k * gap / parts;
                if (!wanted(t)) continue;
                await seekTo(t + 0.3 * gap / parts);
                const next = signature();
                if (next === last) continue;
                last = next;
                await emit(await grab(), t);
            }
        };
        /* The same, by the time the browser reports for each picture shown.
           A seek alone proves nothing. */
        const recover = async (from, to, depth) => {
            const gap = to - from;
            if (depth > 7 || gap < 0.0035 || stopped()) return;
            /* just past the middle: the middle itself is where the second of two
               missing frames begins, and a seek there may show either one */
            const middle = from + gap / 2 + Math.min(0.002, 0.1 * gap);
            const time = await seekTo(middle);
            if (!(time < to - 1e-4)) return;
            if (!(time > from + 1e-4)) {
                /* one frame lasts at least to here; another may still follow it */
                if (to - middle > 0.5 * Math.min(closest, 0.02)) await recover(middle, to, depth + 1);
                return;
            }
            if (Math.abs(time - sought) < 1e-4 && await echoed(sought)) {
                echoes = true;
                await fetchByPicture(from, to);
                return;
            }
            const bmp = await grab();
            const near = Math.min(closest, to - time);
            try { if (time - from > 1.5 * near || checked < 4) await recover(from, time, depth + 1); }
            catch (error) { bmp.close(); throw error; }
            if (completed || emitted >= total || !wanted(time)) bmp.close(); else await emit(bmp, time);
            if (to - time > 1.5 * closest || checked < 4) await recover(time, to, depth + 1);
        };

        const step = async (_now, meta) => {
            if (completed) return;
            busy = true;
            try {
            if (opts.canceled && opts.canceled()) { finish(); return; }
            const skipped = lastPresented ? Math.max(0, meta.presentedFrames - lastPresented - 1) : 0;
            lastPresented = meta.presentedFrames;
            let here = meta.mediaTime;
            /* Pausing and resuming can re-present the frame already handled, and an
               echoing browser names it by the seek that put it there. */
            const fresh = !(echoes && Math.abs(here - sought) < 1e-4) && (before == null || here > before + 1e-6);
            if (fresh && known) {
                /* the file's times are used only while the player agrees with them */
                const near = known.reduce((a, b) => Math.abs(b - here) < Math.abs(a - here) ? b : a);
                if (Math.abs(near - here) < 2e-3) here = near;
                else { known = null; if (echoes) before = null; }
            }
            if (fresh && known && echoes) {
                /* the player agrees with the file: no more need to play it */
                video.pause();
                await fetchKnown(startS - 1e-3, Infinity);
                finish();
                return;
            }
            if (fresh && here >= startS - 1e-6 && emitted < total && (here <= endS + 1e-6 || (before != null && before < endS))) {
                /* STOP THE CLOCK. `onFrame` is pose inference — 100 ms and up per
                   frame — and the video does not wait for it. Registering the next
                   callback only after the await, as this did, means every frame
                   presented while the model was busy is simply gone: the decode
                   then samples at the speed of inference rather than at the frame
                   rate of the clip. Measured on a 30 fps recording, a free
                   consumer got 24 fps, a 40 ms consumer 11.5, and real inference
                   5 — at which point the pipeline refused the clip and told the
                   user to re-record at 60 fps, which would not have helped,
                   because the recording was never the problem. */
                video.pause();
                const since = before;
                if (echoes) {
                    /* Here a callback names the frame about to be shown while the
                       one before it is still drawn, so every picture is asked for. */
                    if (since != null && (closest === Infinity || checked < 4 || here - since > 1.5 * closest)) await fetchByPicture(since, here);
                    if (wanted(here) && !stopped()) {
                        await seekTo(here + Math.min(0.001, 0.25 * closest));
                        const bmp = await grab();
                        picture = signature();
                        await emit(bmp, here);
                    } else picture = null;
                } else {
                    /* A late callback names one frame while the next is already on
                       show. Then ask for the named one again. */
                    const on = pictureTime(video);
                    if (Number.isFinite(on) ? Math.abs(on - here) > 2e-3 : video.currentTime - here > 0.5 * Math.min(closest, 1 / 60)) {
                        const shown = await seekTo(here + 0.25 * Math.min(closest, 1 / 60));
                        if (!(Math.abs(shown - here) < 2e-3)) {
                            /* not confirmed: leave it to be recovered from the next frame */
                            lastPresented = 0;
                            callback = video.requestVideoFrameCallback(step);
                            await video.play().catch(error => finish(error));
                            return;
                        }
                    }
                    const bmp = await grab();
                    /* Playing and pausing still loses frames. Go back for them: the
                       first gaps are always checked, later ones when they are wider
                       than the closest two frames seen. */
                    const missed = since != null && (known ? known.some(t => t > since + 1e-4 && t < here - 1e-4)
                        : checked < 4 || here - since > 1.5 * closest);
                    if (missed) {
                        const already = emitted;
                        try {
                            if (known) await fetchKnown(since, here);
                            else { checked++; await recover(since, here, 0); }
                        } catch (error) { bmp.close(); throw error; }
                        /* a skipped callback is a lost frame only where there was room for one */
                        if (!known) dropped += Math.max(0, Math.min(skipped, Math.round((here - since) / closest) - 1) - (emitted - already));
                        lastPresented = 0;             /* seeking counts as presenting */
                        sought = here;
                        video.currentTime = here;
                        await seeked(video);
                    }
                    if (completed || emitted >= total || !wanted(here)) bmp.close(); else await emit(bmp, here);
                }
            }
            if (fresh) before = here;
            if (video.ended && known && here <= endS) await fetchKnown(here, Infinity);
            if (here > endS || emitted >= total || video.ended) { finish(); return; }
            /* Register BEFORE resuming, or the first frame after the resume can be
               presented with nobody listening for it. */
            callback = video.requestVideoFrameCallback(step);
            busy = false;
            if (video.paused) await video.play().catch(error => finish(error));
            } catch (error) { finish(error); }
            finally { busy = false; }
        };

        callback = video.requestVideoFrameCallback(step);
        await video.play().catch(error => finish(error));
        await done;
        video.pause();
        URL.revokeObjectURL(url);
        if (decodeError) throw decodeError;

        /* What the SOURCE ran at, as distinct from what we managed to sample. The
           two differ only when frames were lost, and telling them apart is what
           lets the pipeline say "this browser could not keep up" rather than
           "your camera is too slow". */
        const spanS = (firstMediaTime != null && lastMediaTime > firstMediaTime)
            ? lastMediaTime - firstMediaTime : 0;
        const sourceFps = spanS > 0 ? (emitted - 1 + dropped) / spanS : null;

        /* A <video> element applies the display matrix itself, so these frames are
           already upright and must NOT be rotated again. The two decode paths
           disagreeing about orientation would mean the same clip analyzed
           differently on two browsers. */
        return {
            frames: emitted, dropped, sourceFps, path: 'video-element',
            timingConfidence: 'reduced', rotationDeg: 0, mirrored: false
        };
    } finally {
        video.pause();
        if (callback != null && video.cancelVideoFrameCallback) video.cancelVideoFrameCallback(callback);
        video.removeAttribute('src');
        video.load();
        URL.revokeObjectURL(url);
    }
}

/**
 * Turn a decoded frame into an upright, downscaled bitmap for inference.
 *
 * This is the step that has to exist. WebCodecs decodes the CODED frame and
 * ignores the container's display matrix, so portrait phone video arrives on
 * its side. BlazePose is trained on upright people: given a runner lying
 * sideways it does not degrade gracefully, it produces a confidently wrong
 * skeleton. Rotating the pixels here — rather than rotating the landmarks
 * afterward — is what lets the model see what the user saw.
 *
 * @param {VideoFrame|ImageBitmap} src
 * @param {number} rotationDeg  0, 90, 180 or 270, clockwise
 * @param {boolean} mirrored
 * @param {number} outW  target width, already in DISPLAY orientation
 * @param {number} outH
 */
export function orientFrame(src, rotationDeg, mirrored, outW, outH) {
    return createFrameOrienter()(src, rotationDeg, mirrored, outW, outH);
}

/** One private drawing surface per decode run. Transferred bitmaps remain owned
 * by the consumer; overlapping analyses never share pixels or transforms. */
export function createFrameOrienter() {
    let canvas, ctx;
    return async (src, rotationDeg, mirrored, outW, outH) => {
        const rot = ((Math.round((rotationDeg || 0) / 90) * 90) % 360 + 360) % 360;
        if (!rot && !mirrored) {
            return createImageBitmap(src, { resizeWidth: outW, resizeHeight: outH, resizeQuality: 'medium' });
        }
        if (!canvas) {
            canvas = typeof OffscreenCanvas !== 'undefined'
                ? new OffscreenCanvas(outW, outH)
                : Object.assign(document.createElement('canvas'), { width: outW, height: outH });
            ctx = canvas.getContext('2d');
        } else if (canvas.width !== outW || canvas.height !== outH) {
            canvas.width = outW; canvas.height = outH;
        }
        ctx.clearRect(0, 0, outW, outH);
        /* the drawing box, in the rotated coordinate system */
        const swap = rot === 90 || rot === 270;
        const drawW = swap ? outH : outW;
        const drawH = swap ? outW : outH;

        ctx.save();
        if (rot === 90) { ctx.translate(outW, 0); ctx.rotate(Math.PI / 2); }
        else if (rot === 180) { ctx.translate(outW, outH); ctx.rotate(Math.PI); }
        else if (rot === 270) { ctx.translate(0, outH); ctx.rotate(-Math.PI / 2); }
        if (mirrored) { ctx.translate(drawW, 0); ctx.scale(-1, 1); }
        ctx.drawImage(src, 0, 0, drawW, drawH);
        ctx.restore();

        return canvas.transferToImageBitmap
            ? canvas.transferToImageBitmap()
            : createImageBitmap(canvas);
    };
}

/**
 * Pictures for the pose model: the whole frame, or a square cut from the
 * ORIGINAL pixels, optionally mirrored or tilted. Landmark models take a small
 * square, so a crop spends all of it on the runner. The turn and mirror from
 * the file are applied here as well.
 */
export function createViewer() {
    const surfaces = new Map();
    const surface = (name, w, h) => {
        let s = surfaces.get(name);
        if (!s) {
            const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h)
                : Object.assign(document.createElement('canvas'), { width: w, height: h });
            surfaces.set(name, s = { canvas, ctx: canvas.getContext('2d', { alpha: false }) });
        } else if (s.canvas.width !== w || s.canvas.height !== h) { s.canvas.width = w; s.canvas.height = h; }
        return s;
    };
    /** Draw the upright W x H frame on a context already set to frame pixels. */
    const drawUpright = (ctx, frame, W, H) => {
        const rot = ((Math.round((frame.rotationDeg || 0) / 90) * 90) % 360 + 360) % 360, swap = rot === 90 || rot === 270;
        const w = swap ? H : W, h = swap ? W : H;
        ctx.save();
        if (rot === 90) { ctx.translate(W, 0); ctx.rotate(Math.PI / 2); }
        else if (rot === 180) { ctx.translate(W, H); ctx.rotate(Math.PI); }
        else if (rot === 270) { ctx.translate(0, H); ctx.rotate(-Math.PI / 2); }
        if (frame.mirrored) { ctx.translate(w, 0); ctx.scale(-1, 1); }
        ctx.drawImage(frame.image, 0, 0, w, h);
        ctx.restore();
    };
    let little = null;
    return {
        drawUpright,
        /** The upright frame at a small size, as RGBA; null where pixels cannot be read. */
        small(frame, W, H, w, h) {
            if (!little) {
                const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h)
                    : Object.assign(document.createElement('canvas'), { width: w, height: h });
                little = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
                little.imageSmoothingQuality = 'medium';
            }
            little.setTransform(w / W, 0, 0, h / H, 0, 0);
            drawUpright(little, frame, W, H);
            try { return little.getImageData(0, 0, w, h).data; } catch { return null; }
        },
        /** @returns {Promise<ImageBitmap>} owned by the caller */
        async take(frame, W, H, view, full, side = 512) {
            const w = view.full ? full.width : side, h = view.full ? full.height : side;
            const { canvas, ctx } = surface(view.full ? 'full' : 'crop', w, h);
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.imageSmoothingQuality = 'high';
            if (view.full) ctx.scale(w / W, h / H);
            else {
                ctx.fillStyle = '#808080';
                ctx.fillRect(0, 0, w, h);
                ctx.translate(w / 2, h / 2);
                if (view.flip) ctx.scale(-1, 1);
                if (view.angle) ctx.rotate(view.angle * Math.PI / 180);
                ctx.scale(w / view.side, h / view.side);
                ctx.translate(-view.cx, -view.cy);
            }
            drawUpright(ctx, frame, W, H);
            return canvas.transferToImageBitmap ? canvas.transferToImageBitmap() : createImageBitmap(canvas);
        }
    };
}

/**
 * Longest-side target for inference. Landmark models resize internally anyway,
 * so feeding 4K costs memory and time and buys nothing.
 */
export function downscaleSize(w, h, longSide = DEFAULT_LONG_SIDE) {
    const m = Math.max(w, h);
    if (!(m > longSide)) return { width: Math.round(w), height: Math.round(h), scale: 1 };
    const s = longSide / m;
    return { width: Math.round(w * s), height: Math.round(h * s), scale: s };
}
