/* ============================================================
   Stride Lab — engine worker.

   The analysis takes a second or more of solid arithmetic on a phone,
   and on the main thread that is a page that does not answer. The
   engine is one pure function, so it runs here unchanged and the page
   only waits for the answer (src/ui/engine.js).
   ============================================================ */
import { runPipeline } from '../src/engine/analyze.js';

self.onmessage = ({ data }) => {
    try { self.postMessage({ result: runPipeline(data.series, data.opts) }); }
    catch (error) { self.postMessage({ error: error.message || String(error) }); }
};
self.postMessage({ ready: true });
