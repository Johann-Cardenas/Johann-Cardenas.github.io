/* ============================================================
   Cutline — keyframe-aware fields bound to a clip path.
   A numeric field shows the value AT THE PLAYHEAD. If the path has
   keyframes, editing writes (or moves) the keyframe under the
   playhead; otherwise it writes the static value. With several clips
   selected, static writes go to every selected clip that has the
   path (batch edit).
   ============================================================ */

import { slider, toggle, select, colorField } from './dom.js';
import { clipById } from '../engine/project.js';
import { getPath, setPath, clamp } from '../engine/util.js';
import { evalKeyframes, setKeyframe, removeKeyframe, keyframeAt } from '../engine/keyframes.js';

export function tauOf(app, c) { return clamp(app.T - c.start, 0, c.duration); }

export function valueAt(app, c, path) {
    const kfs = c.keyframes && c.keyframes[path];
    return kfs && kfs.length ? evalKeyframes(kfs, tauOf(app, c)) : getPath(c, path);
}

function targets(app, q, c, path) {
    const ids = app.sel.has(c.id) ? [...app.sel] : [c.id];
    return ids.map((id) => clipById(q, id)).filter((x) => x && (x.id === c.id || getPath(x, path) !== undefined));
}

export function writeValue(app, q, c, path, v) {
    for (const x of targets(app, q, c, path)) {
        const kfs = x.keyframes && x.keyframes[path];
        if (kfs && kfs.length) setKeyframe(x, path, +tauOf(app, x).toFixed(4), v);
        else setPath(x, path, v);
    }
}

/** Numeric field with an optional keyframe toggle. */
export function num(app, c, path, label, { min = 0, max = 1, step = 0.01, kf = true, unit = '', fmt, log = false, title, def, onFinal } = {}) {
    const v = valueAt(app, c, path) ?? def ?? 0;
    const tau = tauOf(app, c);
    const kfs = c.keyframes && c.keyframes[path];
    const kfInfo = kf ? {
        has: !!(kfs && kfs.length),
        on: !!keyframeAt(c, path, tau),
        toggle: () => app.commit(keyframeAt(c, path, tau) ? 'Remove keyframe' : 'Add keyframe', (q) => {
            const x = clipById(q, c.id);
            if (keyframeAt(x, path, tau)) {
                removeKeyframe(x, path, tau);
                if (x.keyframes[path] && !x.keyframes[path].length) delete x.keyframes[path];
            } else setKeyframe(x, path, +tau.toFixed(4), valueAt(app, x, path) ?? def ?? 0);
        }, { remix: path.startsWith('audio') })
    } : null;
    const row = slider({
        label, min, max, step, value: v, unit, fmt, log, title, kf: kfInfo,
        onInput: (nv, final) => {
            app.live(label, (q) => writeValue(app, q, c, path, nv), final);
            if (final && onFinal) onFinal(nv);
        }
    });
    if (def !== undefined) row.range.dataset.def = def;
    return row;
}

export function bool(app, c, path, label, opts = {}) {
    return toggle(label, getPath(c, path), (on) => app.commit(label, (q) => { for (const x of targets(app, q, c, path)) setPath(x, path, on); }, { remix: !!opts.remix }), opts);
}

export function choice(app, c, path, options, label, opts = {}) {
    const s = select(options, getPath(c, path), (v) => app.commit(label, (q) => {
        const val = typeof getPath(c, path) === 'number' ? +v : v;
        for (const x of targets(app, q, c, path)) setPath(x, path, val);
        opts.after && opts.after(q);
    }, { remix: !!opts.remix }), { title: label });
    return opts.bare ? s : labeled(label, s);
}

export function color(app, c, path, label) {
    return colorField(label, getPath(c, path), (v, final) => app.live(label, (q) => { for (const x of targets(app, q, c, path)) setPath(x, path, v); }, final));
}

export function labeled(label, ctl) {
    const d = document.createElement('div');
    d.className = 'cl-field';
    const l = document.createElement('label');
    l.className = 'cl-field__label';
    l.textContent = label;
    const w = document.createElement('div');
    w.className = 'cl-field__ctl';
    w.appendChild(ctl);
    d.append(l, w);
    return d;
}
