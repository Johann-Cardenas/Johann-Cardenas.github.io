/* ============================================================
   Stride Lab — browser orchestration.

   The engine is pure and knows nothing about any of this. This file
   is the only place that touches decoders, workers and the network,
   and its whole job is to turn a file into a PoseSeries and hand it
   to runEngine(), which runs the engine off this thread.

   Ordering, and why: frames are decoded on the MAIN thread and pose
   runs in a WORKER. The other way round sounds tidier and is worse —
   the <video> fallback decoder needs the DOM, so putting decoding in
   a worker would mean no fallback at all on a browser without
   WebCodecs, which is precisely the browser that needs one.
   ============================================================ */

import { probe, extractFrames, decodeRange, downscaleSize, createViewer } from '../engine/decode/frames.js';
import { createLooker } from '../engine/pose/looks.js';
import { createWitness } from '../engine/pose/witness.js';
import {
    createMediaPipeBackend, createTracker, seriesFromTrack, worldLegLength,
    defaultVariant, MEDIAPIPE_CDN
} from '../engine/pose/mediapipe.js';
import { runEngine } from './engine.js';
import { loadStage2, runStage2 } from '../engine/events/stage2.js';
import { condition } from '../engine/signal/condition.js';
import { slowMotionHint } from '../engine/calib/slowmo.js';
import { CANONICAL, median } from '../engine/types.js';

export const STAGES = [
    { id: 'ingest', label: 'Reading the clip' },
    { id: 'model', label: 'Loading the pose model' },
    { id: 'pose', label: 'Finding you in every frame' },
    { id: 'track', label: 'Following one runner' },
    { id: 'signal', label: 'Conditioning the trajectories' },
    { id: 'events', label: 'Detecting foot strikes and toe-offs' },
    { id: 'metrics', label: 'Computing the measurements' },
    { id: 'score', label: 'Comparing with the reference ranges' }
];

/**
 * @param {Blob} file
 * @param {Object} opts
 * @param {number} opts.heightM
 * @param {string} opts.surface
 * @param {number|null} opts.speedMs
 * @param {'auto'|'sagittal'|'frontal'} opts.view
 * @param {number} [opts.startS]
 * @param {number} [opts.endS]
 * @param {(s:{stage:string, done:number, total:number, label:string}) => void} [opts.onProgress]
 * @param {(p:{index:number, landmarks:Float32Array|null, vis:Float32Array|null, people:number, width:number, height:number, draw:(ctx:any)=>void}) => void} [opts.onPreview]
 * @param {number} [opts.slowMotion]  how many times slower than life the clip plays; 0 or absent asks the file
 * @param {boolean} [opts.thorough]   more than one look per frame (default)
 * @param {() => boolean} [opts.canceled]
 * @param {number} [opts.trackChoice]  a track id, when the user has picked one
 */
export async function analyzeFile(file, opts) {
    const started = performance.now();
    const timing = { modelMs: 0, decodeAndPoseMs: 0, prepareMs: 0, inferMs: 0, analysisMs: 0 };
    const progress = (stage, done = 0, total = 1) => {
        if (opts.onProgress) {
            const s = STAGES.find(x => x.id === stage);
            opts.onProgress({ stage, done, total, label: s ? s.label : stage });
        }
    };

    progress('ingest');
    const info = await probe(file);
    if (info.path === 'video-element' && typeof document === 'undefined') {
        throw new Error('This browser cannot decode the clip.');
    }

    progress('model');
    const modelStarted = performance.now();
    let runner;
    try { runner = await createRunner(opts); }
    catch (error) {
        if (opts.canceled?.()) return { canceled: true };
        throw error;
    }
    timing.modelMs = performance.now() - modelStarted;

    /* ---- decode + infer, streamed ------------------------------------- */
    /* A clip that plays slower than life has every time in it stretched. The
       file's own note is used unless the user said otherwise. */
    const slowMotion = opts.slowMotion > 0 ? opts.slowMotion : info.slowMotion || 1;
    const targetFrames = info.samples
        ? decodeRange(info.samples, opts.startS ?? 0, opts.endS ?? Infinity).wanted.length
        : info.frameCount || 0;
    progress('pose', 0, targetFrames);
    const tracker = createTracker();
    const times = [];
    let width = 0, height = 0, W = 0, H = 0;
    const worldLegs = [];
    let frameIndex = 0;

    /* Orientation. WebCodecs decodes the CODED frame and ignores the
       container's display matrix, so a clip recorded in portrait arrives on its
       side. Everything downstream — the pose model, the scaling, every angle —
       assumes an upright person, so the frames are rotated as they are drawn
       for the model. The <video> fallback has already done this itself and
       says so on each frame, which keeps the two decode paths agreeing. */
    const viewer = createViewer();
    let looker = null, current = null, witness = null;
    const strong = runner.delegate === 'GPU' && runner.variant === 'heavy';
    const see = async (view) => {
        const prepareStarted = performance.now();
        const bitmap = await viewer.take(current, W, H, view, { width, height });
        const inferStarted = performance.now();
        timing.prepareMs += inferStarted - prepareStarted;
        const poses = await runner.infer(bitmap);
        timing.inferMs += performance.now() - inferStarted;
        return poses;
    };

    let decode, decodeError, previewAt = 0;
    const decodeStarted = performance.now();
    try {
        decode = await extractFrames(file, {
            probe: info,
            startS: opts.startS,
            endS: opts.endS,
            canceled: opts.canceled,
            onFrame: async (frame) => {
                const src = frame.image;
                const cw = src.displayWidth || src.width;
                const ch = src.displayHeight || src.height;
                const swapAxes = frame.rotationDeg === 90 || frame.rotationDeg === 270;
                current = frame;
                if (!width) {
                    /* display dimensions, after the quarter turn */
                    W = swapAxes ? ch : cw; H = swapAxes ? cw : ch;
                    ({ width, height } = downscaleSize(W, H));
                    looker = createLooker({
                        see, backendId: runner.backendId, width: W, height: H, fullScale: width / W,
                        /* without a GPU every look costs a third of a second */
                        mirror: strong && opts.thorough !== false ? 'always' : 'doubt',
                        extra: strong && opts.thorough !== false ? 2 : 0
                    });
                }
                const timeS = frame.timestampUs / 1e6;
                /* a small copy of the picture, to tell the runner from what
                   stands in front (pose/witness.js) */
                witness ||= createWitness(W, H, targetFrames || 600);
                witness.add(viewer.small(frame, W, H, witness.width, witness.height));
                const poses = await looker.at(timeS);
                times.push(timeS / slowMotion);
                if (poses.length) {
                    tracker.push(frameIndex, poses);
                    const leg = worldLegLength(poses[0]);
                    if (leg != null) worldLegs.push(leg);
                }
                /* the picture and the skeleton found in it, together, at a rate
                   the eye can follow */
                if (opts.onPreview && performance.now() - previewAt > 60) {
                    previewAt = performance.now();
                    opts.onPreview({
                        index: frameIndex, landmarks: poses[0]?.xy || null, vis: poses[0]?.vis || null,
                        people: poses.length, width, height,
                        draw: (ctx) => { ctx.scale(1 / W, 1 / H); viewer.drawUpright(ctx, frame, W, H); }
                    });
                }
                frameIndex++;
                progress('pose', frameIndex, targetFrames || frameIndex);
            }
        });

    } catch (error) {
        decodeError = error;
    } finally {
        await runner.dispose();
        timing.decodeAndPoseMs = performance.now() - decodeStarted;
    }
    if (decodeError) {
        if (runner.delegate === 'GPU' && opts.preferGpu !== false && !(opts.canceled && opts.canceled())) {
            // A GPU can initialize successfully then lose its context on the
            // first frame. Replay the whole window once on CPU so temporal
            // tracking never combines states from different model instances.
            const retried = await analyzeFile(file, { ...opts, preferGpu: false });
            if (retried.ok) retried.warnings.unshift({ code: 'gpu-fallback', message: 'GPU inference failed. The clip was analyzed again using the CPU.' });
            return retried;
        }
        throw decodeError;
    }

    if (opts.canceled && opts.canceled()) return { canceled: true };
    if (!times.length) {
        return { ok: false, code: 'no-frames', message: 'No frames could be read from this clip.' };
    }

    /* ---- choose the runner --------------------------------------------- */
    progress('track');
    const resolved = tracker.resolve(times.length);
    if (!resolved.chosen) {
        return {
            ok: false, code: 'no-person',
            message: 'We could not find a runner in this clip. Check that the whole body is in frame, including the feet.'
        };
    }
    /* Ask, rather than guess or give up.
       Silently analyzing the wrong person produces a report that looks entirely
       normal and describes somebody else, so a prompt is better than a guess.
       But throwing the analysis away and asking the user to start again would
       mean re-running pose estimation over every frame — the expensive part,
       already done by this point. So the question is asked HERE, with the
       tracks in hand, and the answer resumes the same run. */
    let chosenId = opts.trackChoice;
    if (resolved.ambiguous && chosenId == null) {
        if (typeof opts.onAmbiguous === 'function') {
            chosenId = await opts.onAmbiguous({
                candidates: resolved.candidates,
                frameIndex: resolved.pickFrame,
                timeS: (times[resolved.pickFrame] != null ? times[resolved.pickFrame] : times[0]) * slowMotion
            });
            if (chosenId == null) return { canceled: true };
        } else {
            return {
                ok: false, code: 'multiple-people',
                message: 'More than one person is in frame for most of the clip. Tap the runner you want analyzed.',
                candidates: resolved.candidates,
                recoverable: true
            };
        }
    }
    const track = chosenId != null
        ? (tracker.tracks.find(t => t.id === chosenId) || resolved.chosen)
        : resolved.chosen;

    const series = await seriesFromTrack(track, times, width, height, runner.backendId, witness, opts.canceled);
    if (opts.canceled && opts.canceled()) return { canceled: true };

    /* ---- stage 2, if a model has been dropped in ------------------------ */
    progress('signal');
    let stage2 = null;
    try {
        const model = await loadStage2(opts.stage2Url);
        if (model) {
            const cond = condition(series, { fps: estimateFps(times) });
            stage2 = await runStage2(model, cond, cond.height * 0.35);
        }
    } catch { stage2 = null; }

    /* ---- the pure engine ------------------------------------------------ */
    progress('events');
    const analysisStarted = performance.now();
    const result = await runEngine(series, {
        heightM: opts.heightM,
        massKg: opts.massKg,
        cutoffHz: opts.cutoffHz,
        surface: opts.surface,
        speedMs: opts.speedMs,
        view: opts.view,
        backend: runner.backendId,
        poseModel: runner.variant,
        stage2,
        worldLegLengthM: worldLegs.length ? median(worldLegs) : null,
        /* What the decoder managed, as distinct from what the camera did. Only
           the playback fallback can lose frames, and when it has, the sampled
           rate is ours and not the clip's. */
        droppedFrames: decode ? decode.dropped : 0,
        sourceFps: decode && decode.sourceFps ? decode.sourceFps * slowMotion : null
    });
    timing.analysisMs = performance.now() - analysisStarted;
    progress('metrics');
    progress('score');

    if (result.ok) {
        result.engine.delegate = runner.delegate;
        result.engine.modelVariant = runner.variant;
        result.engine.crossOriginIsolated = typeof crossOriginIsolated !== 'undefined' ? crossOriginIsolated : false;
        result.engine.decodePath = decode.path;
        result.engine.poseWorker = runner.inWorker;
        result.engine.processing = { ...timing, totalMs: performance.now() - started, frames: frameIndex };
        const rotationDeg = decode.rotationDeg || 0, mirrored = !!decode.mirrored;
        result.capture.timingConfidence = decode.timingConfidence;
        result.capture.slowMotion = slowMotion;
        result.capture.tracking = { ...series.tracking, looksTaken: looker.stats.looks, searches: looker.stats.scans };
        result.capture.rotationDeg = rotationDeg;
        result.capture.sourceMirrored = mirrored;
        if (info.codedWidth) result.capture.codedResolution = [info.codedWidth, info.codedHeight];
        result.capture.resolution = [W, H];
        if (rotationDeg) {
            result.warnings.push({
                code: 'rotation-applied',
                message: `This clip is stored ${info.codedWidth}x${info.codedHeight} with a ${rotationDeg}-degree turn in its metadata, which is how phones record in portrait. It was rotated to ${W}x${H} before analysis, so the measurements are in the orientation you filmed.`
            });
        }
        if (mirrored) {
            result.warnings.push({
                code: 'mirrored-source',
                message: 'This clip carries a mirror flag in its metadata, which front-facing cameras often add. It was un-mirrored before analysis — without that, every left and right measurement would have been reported for the wrong leg.'
            });
        }
        if (slowMotion > 1) {
            result.warnings.push({
                code: 'slow-motion',
                message: `This clip plays ${slowMotion} times slower than life. Every time was divided by ${slowMotion}, so the measurements are in real time.`
            });
        }
        if (decode.timingConfidence === 'reduced') {
            result.warnings.unshift({
                code: 'reduced-timing',
                message: 'This browser could not decode the clip frame by frame, so the timestamps came from playback instead. Timing measurements are less precise than they would be in a browser with WebCodecs.'
            });
        }
    }
    /* a stretched clip with no note in the file, and no word from the user */
    const hint = slowMotion === 1 && !(opts.slowMotion > 0) ? slowMotionHint(series) : null;
    if (hint) {
        const message = `The legs move about ${hint.factor} times slower than a runner's. If this is a slow-motion clip, set Clip speed to “Slowed ${hint.factor}×” and analyze it again.`;
        if (result.ok) result.warnings.unshift({ code: 'slow-motion-suspected', message });
        else result.message = message;
    }
    result.series ||= series;
    result.trackCandidates = resolved.candidates;
    if (result.ok && resolved.ambiguous) {
        result.warnings.push({
            code: 'multiple-people',
            message: `More than one person was in frame for much of this clip. The runner you selected was analyzed; the others were ignored.`
        });
    }
    return result;
}

function estimateFps(times) {
    const gaps = [];
    for (let i = 1; i < times.length; i++) gaps.push(times[i] - times[i - 1]);
    gaps.sort((a, b) => a - b);
    const med = gaps[gaps.length >> 1];
    return med > 0 ? 1 / med : 30;
}

/**
 * A pose runner, in a worker when the browser allows it and on the main thread
 * when it does not. The fallback is not a nicety: module workers, dynamic
 * import inside a worker and WASM instantiation all fail on some real
 * configurations, and an app that cannot analyze anything there is worse than
 * one that analyzes slowly. A classic worker is required by the pinned WASM
 * loader's importScripts call; the engine dependency uses dynamic import.
 */
async function createRunner(opts) {
    const preferGpu = opts.preferGpu !== false;
    const variant = opts.variant || defaultVariant();

    if (opts.useWorker !== false && typeof Worker !== 'undefined') {
        let worker;
        try {
            worker = new Worker(new URL('../../workers/pose.worker.js', import.meta.url));
            const ready = await new Promise((res, rej) => {
                let poll, settled = false;
                const finish = (error, value) => {
                    if (settled) return;
                    settled = true;
                    clearTimeout(to); clearInterval(poll);
                    worker.onmessage = worker.onerror = null;
                    if (error) rej(error); else res(value);
                };
                const to = setTimeout(() => finish(new Error('worker init timed out')), 120000);
                if (opts.canceled) poll = setInterval(() => {
                    if (opts.canceled()) finish(new Error('Analysis canceled.'));
                }, 100);
                worker.onmessage = (e) => {
                    if (e.data.t === 'ready') finish(null, e.data);
                    else if (e.data.t === 'error') finish(new Error(e.data.message));
                };
                worker.onerror = (e) => finish(new Error(e.message || 'worker failed'));
                try { worker.postMessage({ t: 'init', modelBase: MEDIAPIPE_CDN, preferGpu, variant }); }
                catch (error) { finish(error); }
            });

            const waiting = new Map();
            let nextRequest = 0;
            const fail = message => {
                for (const request of waiting.values()) { clearTimeout(request.timeout); request.reject(new Error(message)); }
                waiting.clear();
            };
            worker.onerror = event => fail(event.message || 'Pose inference worker failed.');
            worker.onmessage = (e) => {
                if (e.data.t === 'poses') {
                    const r = waiting.get(e.data.index);
                    if (r) { waiting.delete(e.data.index); clearTimeout(r.timeout); r.resolve(e.data.poses); }
                } else if (e.data.t === 'error') {
                    fail(e.data.message || 'Pose inference failed.');
                }
            };

            return {
                backendId: ready.backend,
                delegate: ready.delegate,
                variant: ready.variant,
                inWorker: true,
                infer(bitmap) {
                    const index = nextRequest++;
                    return new Promise((resolve, reject) => {
                        const timeout = setTimeout(() => fail('Pose inference timed out for a frame.'), 60000);
                        waiting.set(index, { resolve, reject, timeout });
                        try { worker.postMessage({ t: 'frame', image: bitmap, index }, [bitmap]); }
                        catch (error) { fail(error.message); try { bitmap.close(); } catch {} }
                    });
                },
                async dispose() { fail('Pose runner disposed.'); worker.terminate(); }
            };
        } catch (error) {
            if (worker) worker.terminate();
            if (opts.canceled?.()) throw error;
            /* fall through to the main thread */
        }
    }

    const backend = createMediaPipeBackend();
    await backend.init({ modelBase: MEDIAPIPE_CDN, preferGpu, variant });
    return {
        backendId: backend.id,
        delegate: backend.info.delegate,
        variant: backend.info.variant,
        inWorker: false,
        async infer(bitmap) {
            try { return await backend.infer(bitmap) || []; }
            finally { try { bitmap.close(); } catch { /* already closed */ } }
        },
        async dispose() { backend.dispose(); }
    };
}

/** Canonical landmark names, re-exported for the overlay renderer. */
export { CANONICAL };
