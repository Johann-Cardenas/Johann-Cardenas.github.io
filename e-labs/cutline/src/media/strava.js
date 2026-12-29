/* ============================================================
   Cutline — reads the user's own year from Strava, in the browser.

   Strava has no sign-in for pages without a server: the last step needs
   an application's secret. So the user signs in through an application
   of their own (strava.com/settings/api, free with a subscription). Its
   ID and secret are typed here, used for one exchange with Strava, and
   kept in memory only: nothing is stored, and nothing goes to any other
   server. Read access only.
   ============================================================ */

import { readActivities } from '../engine/year.js';

const API = 'https://www.strava.com/api/v3';
const CHANNEL = 'cutline-strava';

/** The page Strava returns to; its domain is what the application's "Authorization Callback Domain" must hold. */
export const returnPage = () => new URL('../../strava.html', import.meta.url).href;

/** Opens Strava's own permission window and resolves with its one-time code. Call it straight from a click. */
export function askPermission(clientId, { timeout = 5 * 60e3, signal } = {}) {
    const state = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
    const q = new URLSearchParams({ client_id: clientId, response_type: 'code', redirect_uri: returnPage(), approval_prompt: 'auto', scope: 'read,activity:read_all', state });
    const win = window.open(`https://www.strava.com/oauth/authorize?${q}`, `cutline-strava-${state}`, 'width=620,height=780');       // its own window each time: the last one may still be closing
    if (!win) return Promise.reject(new Error('The browser blocked the Strava window. Allow pop-ups for this page and try again.'));
    return new Promise((res, rej) => {
        const ch = new BroadcastChannel(CHANNEL);
        const end = (fn, v) => { clearTimeout(tm); ch.close(); fn(v); };
        const tm = setTimeout(() => end(rej, new Error('No answer from the Strava window.')), timeout);
        // whether the window was closed cannot be seen from here once it shows Strava, so the user says so
        if (signal) signal.addEventListener('abort', () => { try { win.close(); } catch { /* gone */ } end(rej, new Error('Cancelled.')); }, { once: true });
        ch.onmessage = (e) => {
            const m = e.data || {};
            if (m.state !== state) return;                       // an answer to some other request
            if (m.error || !m.code) end(rej, new Error('Strava access was not given.'));
            else if (!/activity:read/.test(m.scope || '')) end(rej, new Error('Strava did not give access to activities. Leave that box ticked in its window.'));
            else end(res, m.code);
        };
    });
}

async function call(url, init) {
    let r;
    try { r = await fetch(url, init); } catch { throw new Error(init && init.signal && init.signal.aborted ? 'Cancelled.' : 'Strava could not be reached. Check the connection.'); }
    if (r.status === 429) throw new Error('Strava\'s request limit is reached. It opens again within 15 minutes.');
    const body = await r.json().catch(() => null);
    if (r.ok) return body;
    const e = body && body.errors && body.errors[0];
    if (e && e.resource === 'Application') throw new Error('Strava does not recognise this application. Check the Client ID and the Client Secret.');
    if (r.status === 401) throw new Error('Strava refused the sign-in. Connect again.');
    throw new Error(`Strava answered ${r.status}${body && body.message ? ` (${body.message})` : ''}.`);
}

/** One-time code to an access token (valid six hours; held by the caller, never stored). */
export async function exchange(clientId, secret, code) {
    const r = await call(`${API}/oauth/token`, { method: 'POST', body: new URLSearchParams({ client_id: clientId, client_secret: secret, code, grant_type: 'authorization_code' }) });
    if (!r || !r.access_token) throw new Error('Strava gave no access.');
    return r.access_token;
}

/**
 * Every activity of a year: 200 per page until a page comes back empty
 * (Strava's own rule for the end; a short page can be followed by more).
 * Asked with a day to spare on either side, then kept by local date.
 */
export async function fetchYear(token, year, { onPage, signal } = {}) {
    const after = Date.UTC(year, 0, 1) / 1000 - 86400, before = Date.UTC(year + 1, 0, 1) / 1000 + 86400, pages = [];
    for (let page = 1; page <= 100; page++) {
        if (signal && signal.aborted) throw new Error('Cancelled.');
        const list = await call(`${API}/athlete/activities?after=${after}&before=${before}&per_page=200&page=${page}`, { headers: { Authorization: `Bearer ${token}` }, signal });
        if (!Array.isArray(list)) throw new Error('Strava sent something other than a list of activities.');
        if (!list.length) return readActivities(pages.length ? pages : [[]], year).activities;
        pages.push(list);
        onPage && onPage(pages.reduce((n, p) => n + p.length, 0), page);
    }
    throw new Error('Strava kept sending activities past 20,000. Stopped.');
}

/** Name, preferred units and, when the picture's server allows it, the profile picture. */
export async function fetchProfile(token) {
    const a = await call(`${API}/athlete`, { headers: { Authorization: `Bearer ${token}` } });
    let picture = null;
    if (/^https:/.test(a.profile || '')) {
        try { const r = await fetch(a.profile, { mode: 'cors', credentials: 'omit' }); if (r.ok) { const b = await r.blob(); if (/^image\//.test(b.type)) picture = b; } } catch { /* the user picks a file instead */ }
    }
    return { name: [a.firstname, a.lastname].filter(Boolean).join(' '), units: a.measurement_preference === 'feet' ? 'mi' : 'km', picture };
}
