/* ============================================================
   Stride Lab — the engine, off the main thread.

   Same function, same answer, in a worker, so the page keeps drawing
   and answering while it runs. Where a module worker cannot start, the
   engine runs right here instead: slower to respond, never different.
   ============================================================ */
import { runPipeline } from '../engine/analyze.js';

/** A worker that has not loaded by then is not coming. */
const START_MS = 8000;

/**
 * @param {import('../engine/types.js').PoseSeries} series
 * @param {Object} opts  see runPipeline
 */
export async function runEngine(series, opts) {
    let result = null;
    try { result = await inWorker(series, opts); }
    catch { /* no worker here, or it failed: the main thread decides */ }
    if (!result) return runPipeline(series, opts);
    if (result.engine) result.engine.analysisWorker = true;
    return result;
}

function inWorker(series, opts) {
    if (typeof Worker === 'undefined') return Promise.resolve(null);
    return new Promise((resolve, reject) => {
        const worker = new Worker(new URL('../../workers/engine.worker.js', import.meta.url), { type: 'module' });
        const done = (settle, value) => { clearTimeout(late); worker.terminate(); settle(value); };
        const late = setTimeout(() => done(reject, new Error('engine worker did not start')), START_MS);
        worker.onerror = (e) => done(reject, new Error(e.message || 'engine worker failed'));
        worker.onmessage = ({ data }) => {
            if (data.ready) {
                clearTimeout(late);
                try { worker.postMessage({ series, opts }); } catch (error) { done(reject, error); }
            } else if (data.result) done(resolve, data.result);
            else done(reject, new Error(data.error));
        };
    });
}
