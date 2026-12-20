/* Cutline — pacing that survives a hidden tab.

   Browsers clamp setTimeout in background tabs to 1 s, and after a few
   minutes hidden to once a minute ("intensive throttling"). An export
   loop that yields or waits with setTimeout therefore crawls or stops
   when the user switches tabs or the screen locks. A MessageChannel
   message is a task that is not subject to timer clamping, so yielding
   through one keeps the loop running at full speed. */

let chan = null;
const queue = [];
function port() {
    if (chan) return chan;
    chan = new MessageChannel();
    chan.port1.onmessage = () => { const fn = queue.shift(); if (fn) fn(); };
    return chan;
}

/** Yield to the event loop (lets encoder/decoder callbacks run). Not throttled. */
export function yieldNow() {
    if (typeof MessageChannel === 'undefined') return new Promise((r) => setTimeout(r, 0));
    return new Promise((r) => { queue.push(r); port().port2.postMessage(0); });
}

/** Wait about `ms` milliseconds without depending on timer clamping.
    (Measured: a visible but busy page ran setTimeout(2) in 97 ms.) */
export async function waitMs(ms) {
    const end = performance.now() + ms;
    while (performance.now() < end) await yieldNow();
}

/** Wait until `cond()` is true, yielding between checks (with a timeout in ms). */
export async function until(cond, timeout = 30000) {
    const end = performance.now() + timeout;
    while (!cond()) {
        if (performance.now() > end) return false;
        await yieldNow();
    }
    return true;
}
