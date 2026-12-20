/* Cutline — import from a link.

   A static page can only download what the other server allows it to
   (CORS). Direct file links on hosts that send Access-Control-Allow-Origin
   work; streaming sites (YouTube, TikTok, Instagram, …) do not serve files
   at their page URLs, sign and lock their media streams, and their terms
   forbid downloading outside their own apps. Getting audio out of them
   needs a server-side ripper, which would also mean sending your links to
   a third party, so Cutline does not do it and says so plainly. */

const STREAM_SITES = [
    [/(^|\.)youtube\.com$|(^|\.)youtu\.be$|(^|\.)youtube-nocookie\.com$|(^|\.)music\.youtube\.com$/, 'YouTube'],
    [/(^|\.)tiktok\.com$/, 'TikTok'],
    [/(^|\.)instagram\.com$/, 'Instagram'],
    [/(^|\.)facebook\.com$|(^|\.)fb\.watch$/, 'Facebook'],
    [/(^|\.)vimeo\.com$/, 'Vimeo'],
    [/(^|\.)spotify\.com$/, 'Spotify'],
    [/(^|\.)soundcloud\.com$/, 'SoundCloud'],
    [/(^|\.)twitter\.com$|(^|\.)x\.com$/, 'X'],
    [/(^|\.)twitch\.tv$/, 'Twitch']
];

const MEDIA_EXT = /\.(mp4|m4v|mov|webm|mkv|mp3|m4a|aac|wav|ogg|oga|opus|flac|gif|png|jpe?g|webp|avif|srt|vtt|cube)$/i;

/**
 * What kind of link this is.
 * @returns {{ok:boolean, kind:'direct'|'page'|'stream'|'invalid', site?:string, url?:string, name?:string}}
 */
export function classifyLink(text) {
    let u;
    try { u = new URL(String(text || '').trim()); } catch { return { ok: false, kind: 'invalid' }; }
    if (!/^https?:$/.test(u.protocol)) return { ok: false, kind: 'invalid' };
    const host = u.hostname.toLowerCase();
    for (const [re, site] of STREAM_SITES) if (re.test(host)) return { ok: false, kind: 'stream', site, url: u.href };
    const last = decodeURIComponent(u.pathname.split('/').pop() || '');
    if (MEDIA_EXT.test(last)) return { ok: true, kind: 'direct', url: u.href, name: last };
    return { ok: true, kind: 'page', url: u.href, name: last || host };
}

const EXT_FOR = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/ogg': 'ogg', 'audio/flac': 'flac', 'image/gif': 'gif', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

/** Download a direct media link into a File. Throws a readable message. */
export async function fetchLink(text, { signal } = {}) {
    const info = classifyLink(text);
    if (info.kind === 'invalid') throw new Error('That is not a web link (it should start with https://).');
    if (info.kind === 'stream') throw Object.assign(new Error(`${info.site} links cannot be imported.`), { site: info.site });
    let r;
    try { r = await fetch(info.url, { signal, mode: 'cors', credentials: 'omit' }); }
    catch (e) { if (signal && signal.aborted) throw e; throw new Error('The site did not allow the download (no CORS permission), or you are offline. Download the file, then drop it here.'); }
    if (!r.ok) throw new Error(`The site answered ${r.status} ${r.statusText || ''}`.trim() + '.');
    const type = (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (type.startsWith('text/html')) throw new Error('That link is a web page, not a media file. Use a link that ends in .mp4, .mp3, .wav, .jpg …');
    const blob = await r.blob();
    let name = info.name && MEDIA_EXT.test(info.name) ? info.name : `link.${EXT_FOR[type] || 'bin'}`;
    return new File([blob], name, { type: type || blob.type });
}
