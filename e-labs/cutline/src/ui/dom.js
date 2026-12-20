/* ============================================================
   Cutline — tiny DOM kit: element builder, icons, toasts, menus,
   modals, sliders with keyframe toggles. No framework.
   ============================================================ */

export function h(tag, attrs, ...kids) {
    const [name, ...cls] = tag.split('.');
    const el = document.createElement(name || 'div');
    if (cls.length) el.className = cls.join(' ');
    if (attrs) {
        for (const [k, v] of Object.entries(attrs)) {
            if (v === undefined || v === null || v === false) continue;
            if (k === 'class') el.className += (el.className ? ' ' : '') + v;
            else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
            else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
            else if (k === 'dataset') Object.assign(el.dataset, v);
            else if (k in el && k !== 'list' && typeof v !== 'string') el[k] = v;
            else el.setAttribute(k, v === true ? '' : v);
        }
    }
    for (const k of kids.flat(Infinity)) {
        if (k === null || k === undefined || k === false) continue;
        el.appendChild(k instanceof Node ? k : document.createTextNode(String(k)));
    }
    return el;
}

export const icon = (name, extra = '') => h('i', { class: `fas fa-${name} ${extra}`.trim(), 'aria-hidden': 'true' });

export function btn(label, onClick, { icon: ic, title, cls = '', primary = false, disabled = false, pressed } = {}) {
    const b = h('button.cl-btn', { type: 'button', title: title || (typeof label === 'string' ? label : ''), class: `${cls}${primary ? ' cl-btn--primary' : ''}`, onclick: onClick, disabled });
    if (pressed !== undefined) b.setAttribute('aria-pressed', pressed ? 'true' : 'false');
    if (ic) b.appendChild(icon(ic));
    if (label) b.appendChild(h('span', null, label));
    if (!label && title) b.setAttribute('aria-label', title);
    return b;
}

export const iconBtn = (ic, title, onClick, opts = {}) => btn('', onClick, { ...opts, icon: ic, title, cls: `cl-icon-btn ${opts.cls || ''}` });

export function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

/* ---------- toasts ---------- */
let toastHost = null;
export function toast(msg, kind = 'info', ms = 3200) {
    if (!toastHost) { toastHost = h('div.cl-toasts', { role: 'status', 'aria-live': 'polite' }); document.body.appendChild(toastHost); }
    const t = h('div.cl-toast', { class: `cl-toast--${kind}` }, msg);
    toastHost.appendChild(t);
    setTimeout(() => { t.classList.add('is-out'); setTimeout(() => t.remove(), 300); }, ms);
    return t;
}

/* ---------- modal ---------- */
export function modal(title, body, { actions = [], wide = false, onClose } = {}) {
    const close = () => { back.remove(); document.removeEventListener('keydown', esc); onClose && onClose(); };
    const esc = (e) => { if (e.key !== 'Escape') return; const all = document.querySelectorAll('.cl-modal-back'); if (all[all.length - 1] === back) close(); };   // only the top dialog
    const dlg = h('div.cl-modal', { role: 'dialog', 'aria-modal': 'true', 'aria-label': title, class: wide ? 'cl-modal--wide' : '' },
        h('div.cl-modal__head', null, h('h2', null, title), iconBtn('times', 'Close', close)),
        h('div.cl-modal__body', null, body),
        actions.length ? h('div.cl-modal__foot', null, actions.map((a) => btn(a.label, () => { if (a.onClick(close) !== false && a.close !== false) close(); }, { primary: a.primary, icon: a.icon }))) : null);
    const back = h('div.cl-modal-back', { onclick: (e) => { if (e.target === back) close(); } }, dlg);
    document.querySelector('.Cutline')?.appendChild(back) || document.body.appendChild(back);
    document.addEventListener('keydown', esc);
    setTimeout(() => { const f = dlg.querySelector('input,select,textarea,button:not(.cl-icon-btn)'); f && f.focus(); }, 30);
    return { close, el: dlg, body: dlg.querySelector('.cl-modal__body') };
}

export function confirmBox(title, text, okLabel = 'OK') {
    return new Promise((res) => {
        modal(title, h('p', null, text), { actions: [{ label: 'Cancel', onClick: () => res(false) }, { label: okLabel, primary: true, onClick: () => res(true) }], onClose: () => res(false) });
    });
}

export function promptBox(title, value = '', { multiline = false, placeholder = '' } = {}) {
    return new Promise((res) => {
        const inp = multiline ? h('textarea.cl-input', { rows: 6, placeholder }) : h('input.cl-input', { type: 'text', placeholder });
        inp.value = value;
        let done = false;
        const m = modal(title, inp, { actions: [{ label: 'Cancel', onClick: () => { done = true; res(null); } }, { label: 'OK', primary: true, onClick: () => { done = true; res(inp.value); } }], onClose: () => { if (!done) res(null); } });
        if (!multiline) inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { done = true; res(inp.value); m.close(); } });
    });
}

/* ---------- context menu ----------
   items: '-' | { label, icon, key, disabled, checked, title, onClick } |
   { label, icon, submenu: items | () => items }. A submenu opens beside
   its row on hover, click or ArrowRight; ArrowLeft/Escape goes back. */
let menuEls = [];
export function closeMenu() { for (const m of menuEls) m.remove(); menuEls = []; document.removeEventListener('pointerdown', outside, true); }
function outside(e) { if (!menuEls.some((m) => m.contains(e.target))) closeMenu(); }
function place(el, x, y, alt) {
    const r = el.getBoundingClientRect();
    let left = x, top = y;
    if (left + r.width > innerWidth - 8) left = alt !== undefined ? Math.max(8, alt - r.width) : innerWidth - r.width - 8;
    if (top + r.height > innerHeight - 8) top = Math.max(8, innerHeight - r.height - 8);
    el.style.left = Math.max(8, left) + 'px';
    el.style.top = top + 'px';
}
function buildMenu(items, depth) {
    const el = h('div.cl-menu', { role: 'menu' });
    el.dataset.depth = depth;
    const dropBelow = () => { for (const m of menuEls.filter((x) => +x.dataset.depth > depth)) m.remove(); menuEls = menuEls.filter((x) => +x.dataset.depth <= depth); };
    const openSub = (row, it, focus) => {
        dropBelow();
        const list = typeof it.submenu === 'function' ? it.submenu() : it.submenu;
        const sub = buildMenu(list, depth + 1);
        sub.parentRow = row;
        (document.querySelector('.Cutline') || document.body).appendChild(sub);
        menuEls.push(sub);
        const r = row.getBoundingClientRect();
        place(sub, r.right + 2, r.top - 4, r.left - 2);
        row.setAttribute('aria-expanded', 'true');
        if (focus) sub.querySelector('button:not(:disabled)')?.focus();
    };
    for (const it of items) {
        if (!it) continue;
        if (it === '-') { el.appendChild(h('hr')); continue; }
        const row = h('button.cl-menu__item', { type: 'button', role: 'menuitem', disabled: it.disabled, title: it.title || null, class: it.checked ? 'is-checked' : '' },
            it.icon ? icon(it.icon) : h('span.cl-menu__sp'), h('span', null, it.label),
            it.key ? h('kbd', null, it.key) : null,
            it.submenu ? icon('chevron-right', 'cl-menu__more') : it.checked ? icon('check', 'cl-menu__more') : null);
        if (it.submenu) {
            row.setAttribute('aria-haspopup', 'menu');
            let t = 0;
            row.addEventListener('pointerenter', () => { clearTimeout(t); t = setTimeout(() => openSub(row, it, false), 120); });
            row.addEventListener('pointerleave', () => clearTimeout(t));
            row.addEventListener('click', () => openSub(row, it, true));
            row.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') { e.preventDefault(); openSub(row, it, true); } });
        } else {
            row.addEventListener('pointerenter', dropBelow);
            row.addEventListener('click', () => { closeMenu(); it.onClick && it.onClick(); });
        }
        el.appendChild(row);
    }
    el.addEventListener('keydown', (e) => {
        const rows = [...el.querySelectorAll(':scope > button:not(:disabled)')];
        const i = rows.indexOf(document.activeElement);
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = rows.length; if (!n) return; rows[e.key === 'ArrowDown' ? (i < 0 ? 0 : (i + 1) % n) : (i < 0 ? n - 1 : (i - 1 + n) % n)].focus(); }
        else if (e.key === 'Escape' || (e.key === 'ArrowLeft' && depth > 0)) {
            e.preventDefault(); e.stopPropagation();
            if (depth === 0) closeMenu();
            else { const back = el.parentRow; el.remove(); menuEls = menuEls.filter((x) => x !== el); back?.removeAttribute('aria-expanded'); back?.focus(); }
        }
    });
    return el;
}
export function menu(x, y, items) {
    closeMenu();
    const el = buildMenu(items, 0);
    (document.querySelector('.Cutline') || document.body).appendChild(el);
    menuEls = [el];
    place(el, x, y);
    setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);
    el.querySelector('button:not(:disabled)')?.focus();
    return el;
}

/* ---------- fields ---------- */

export function select(options, value, onChange, { title } = {}) {
    const s = h('select.cl-select', { title, onchange: () => onChange(s.value) });
    for (const o of options) {
        const [v, label] = Array.isArray(o) ? o : [o, o];
        const opt = h('option', { value: v }, label);
        if (String(v) === String(value)) opt.selected = true;
        s.appendChild(opt);
    }
    return s;
}

/**
 * Range + number with an optional keyframe toggle.
 * opts: { min, max, step, value, onInput(v, final), fmt, kf: {on, has, toggle()} , label, unit }
 */
export function slider({ label, min, max, step = 0.01, value, onInput, fmt, kf, unit = '', title, log = false }) {
    const toPos = (v) => (log ? (Math.log(v) - Math.log(min)) / (Math.log(max) - Math.log(min)) * 1000 : v);
    const fromPos = (x) => (log ? Math.exp(Math.log(min) + (x / 1000) * (Math.log(max) - Math.log(min))) : +x);
    const range = h('input.cl-range', { type: 'range', min: log ? 0 : min, max: log ? 1000 : max, step: log ? 1 : step, 'aria-label': label });
    range.value = toPos(value);
    const num = h('input.cl-num', { type: 'number', min, max, step, 'aria-label': label + ' value' });
    const show = (v) => { num.value = fmt ? fmt(v) : (+v).toFixed(step >= 1 ? 0 : step >= 0.1 ? 1 : 2); };
    show(value);
    range.addEventListener('input', () => { const v = fromPos(range.value); show(v); onInput(v, false); });
    range.addEventListener('change', () => onInput(fromPos(range.value), true));
    num.addEventListener('change', () => { let v = parseFloat(num.value); if (!Number.isFinite(v)) return; v = Math.min(max, Math.max(min, v)); range.value = toPos(v); onInput(v, true); });
    range.addEventListener('dblclick', () => { if (range.dataset.def !== undefined) { const v = +range.dataset.def; range.value = toPos(v); show(v); onInput(v, true); } });
    const kfBtn = kf ? h('button.cl-kf', { type: 'button', title: kf.has ? (kf.on ? 'Remove keyframe here' : 'Add keyframe here') : 'Add a keyframe at the playhead', 'aria-pressed': kf.on ? 'true' : 'false', class: kf.has ? 'has' : '', onclick: kf.toggle }, h('span.cl-kf__d')) : null;
    const row = h('div.cl-field', { title }, h('label.cl-field__label', null, label, unit ? h('span.cl-unit', null, unit) : null), h('div.cl-field__ctl', null, range, num, kfBtn));
    row.range = range;
    return row;
}

export function toggle(label, value, onChange, { title } = {}) {
    const inp = h('input', { type: 'checkbox', checked: !!value, onchange: () => onChange(inp.checked) });
    return h('label.cl-toggle', { title }, inp, h('span.cl-toggle__track'), h('span', null, label));
}

export function colorField(label, value, onChange) {
    const c = h('input.cl-color', { type: 'color', value: value || '#000000' });
    const t = h('input.cl-hex', { type: 'text', value: value || '#000000', maxlength: 7, 'aria-label': label + ' hex' });
    c.addEventListener('input', () => { t.value = c.value; onChange(c.value, false); });
    c.addEventListener('change', () => onChange(c.value, true));
    t.addEventListener('change', () => { if (/^#[0-9a-f]{6}$/i.test(t.value)) { c.value = t.value; onChange(t.value, true); } });
    return h('div.cl-field', null, h('label.cl-field__label', null, label), h('div.cl-field__ctl.cl-field__ctl--color', null, c, t));
}

export function segmented(options, value, onChange) {
    const g = h('div.cl-seg', { role: 'radiogroup' });
    for (const o of options) {
        const [v, label, ic] = Array.isArray(o) ? o : [o, o];
        g.appendChild(h('button.cl-seg__b', { type: 'button', role: 'radio', 'aria-checked': String(v) === String(value) ? 'true' : 'false', title: typeof label === 'string' ? label : v, onclick: () => onChange(v) }, ic ? icon(ic) : null, ic && !label ? null : label));
    }
    return g;
}

export function section(title, body, { open = true, actions } = {}) {
    const d = h('details.cl-sec', { open });
    d.appendChild(h('summary.cl-sec__head', null, h('span', null, title), actions ? h('span.cl-sec__actions', { onclick: (e) => e.stopPropagation() }, actions) : null));
    d.appendChild(h('div.cl-sec__body', null, body));
    return d;
}

/** Small info tip (details element; Stride Lab convention). */
export function tip(text) {
    return h('details.cl-tip', null, h('summary', { 'aria-label': 'More information' }, icon('info-circle')), h('div.cl-tip__body', null, text));
}

export function download(blob, name) {
    const a = h('a', { href: URL.createObjectURL(blob), download: name });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

export function pickFiles({ accept = '', multiple = true } = {}) {
    return new Promise((res) => {
        const inp = h('input', { type: 'file', accept, multiple, style: { display: 'none' } });
        inp.addEventListener('change', () => { res([...inp.files]); inp.remove(); });
        document.body.appendChild(inp);
        inp.click();
    });
}

export const fmtBytes = (n) => (n > 1e9 ? (n / 1e9).toFixed(2) + ' GB' : n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : n > 1e3 ? (n / 1e3).toFixed(0) + ' kB' : n + ' B');
