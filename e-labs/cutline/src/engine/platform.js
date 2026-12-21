/* ============================================================
   Cutline — publishing: platform guides, export presets, licensing
   and the pre-flight check.

   SAFE ZONES ARE GUIDES, NOT SPECIFICATIONS. None of TikTok, Instagram
   or YouTube publishes a guaranteed pixel box for organic vertical
   video, and their interfaces change. The figures below are the
   commonly used third-party readings, each with its source, on a
   1080 x 1920 frame; the overlay scales them to the canvas.
   ============================================================ */

import { projectDuration } from './project.js';
import { trackById } from './project.js';

export const SAFE_ZONES = {
    tiktok: {
        label: 'TikTok', top: 108, bottom: 320, left: 60, right: 120,
        source: 'Ignite Social Media, "What are the safe zones for TikToks and Instagram Reels"',
        url: 'https://www.ignitesocialmedia.com/content-creation/what-are-the-safe-zones-for-tiktoks-and-instagram-reels/'
    },
    reels: {
        label: 'Instagram Reels', top: 0.14 * 1920, bottom: 0.35 * 1920, left: 0.06 * 1080, right: 0.06 * 1080,
        source: "Meta's Reels safe-zone diagram (14% top, 35% bottom, 6% sides) as read by third-party guides",
        url: 'https://admanage.ai/instagram-reels-safe-zone'
    },
    shorts: {
        label: 'YouTube Shorts', top: 120, bottom: 300, left: 0, right: 96,
        source: 'Adaptly, "Social media safe zones" (984 x 1500 px central area)',
        url: 'https://adaptlypost.com/blog/social-media-safe-zones-2026-complete-guide'
    }
};

/** The intersection of all three: the area safe everywhere. */
export const SAFE_ALL = (() => {
    const z = Object.values(SAFE_ZONES);
    return {
        label: 'All three', top: Math.max(...z.map((s) => s.top)), bottom: Math.max(...z.map((s) => s.bottom)),
        left: Math.max(...z.map((s) => s.left)), right: Math.max(...z.map((s) => s.right)), source: 'Union of the three guides above'
    };
})();

/** Safe rectangle in canvas fractions [x0, y0, x1, y1]. */
export function safeRect(key, w = 1080, h = 1920) {
    const z = key === 'all' ? SAFE_ALL : SAFE_ZONES[key];
    if (!z) return [0, 0, 1, 1];
    // guides are for 9:16; scale by height for vertical guides, width for horizontal
    return [z.left / 1080, z.top / 1920, 1 - z.right / 1080, 1 - z.bottom / 1920];
}

/* Duration limits. "max" is the longest the platform accepts; these
   change often, so the source and the date checked are recorded. */
export const DURATION_LIMITS = {
    tiktok: { label: 'TikTok', max: 600, note: '10 min when recorded in the app; uploads up to 60 min', checked: '2026-12' },
    reels: { label: 'Instagram Reels', max: 180, note: '3 min is the documented limit; longer uploads have been reported but are not confirmed by Meta', checked: '2026-12' },
    shorts: { label: 'YouTube Shorts', max: 180, note: '3 min since October 2024', checked: '2026-12' }
};

/* Export presets: one tap per destination. Bitrates are this app's
   recommendations for H.264 at the given size, not platform rules. */
export const EXPORT_PRESETS = {
    tiktok: { label: 'TikTok', aspect: '9:16', resolution: 1080, fps: 30, mbps: 16, codec: 'avc', limit: 'tiktok', zone: 'tiktok' },
    reels: { label: 'Instagram Reels', aspect: '9:16', resolution: 1080, fps: 30, mbps: 16, codec: 'avc', limit: 'reels', zone: 'reels' },
    shorts: { label: 'YouTube Shorts', aspect: '9:16', resolution: 1080, fps: 30, mbps: 16, codec: 'avc', limit: 'shorts', zone: 'shorts' },
    square: { label: 'Square feed (1:1)', aspect: '1:1', resolution: 1080, fps: 30, mbps: 10, codec: 'avc' },
    portrait: { label: 'Portrait feed (4:5)', aspect: '4:5', resolution: 1080, fps: 30, mbps: 10, codec: 'avc' },
    landscape: { label: 'Landscape (16:9)', aspect: '16:9', resolution: 1080, fps: 30, mbps: 14, codec: 'avc' },
    hq4k: { label: '4K master (9:16)', aspect: '9:16', resolution: 2160, fps: 30, mbps: 40, codec: 'avc' }
};

/** Output pixel size for an aspect and a "resolution" (the short side). */
export function outputSize(aspect, resolution) {
    const [a, b] = aspect.split(':').map(Number);
    const short = resolution;
    let w, h;
    if (a <= b) { w = short; h = Math.round((short * b) / a); } else { h = short; w = Math.round((short * a) / b); }
    // encoders want even dimensions; H.264 macroblocks prefer multiples of 2 at least
    return { width: w - (w % 2), height: h - (h % 2) };
}

/** Recommended bitrate (bits/s) scaled from the 1080p figure by pixel count and fps. */
export function recommendedBitrate(width, height, fps, mbpsAt1080p30 = 16) {
    const scale = (width * height) / (1080 * 1920);
    return Math.round(mbpsAt1080p30 * 1e6 * Math.pow(scale, 0.75) * Math.pow(fps / 30, 0.6));
}

/** H.264 codec string with a level that covers the frame size and rate. */
export function avcCodecFor(width, height, fps, bitrate = 0) {
    const mbs = Math.ceil(width / 16) * Math.ceil(height / 16);
    const rate = mbs * fps;
    // [level, max frame MBs, max MB/s, max bitrate in High profile (MaxBR x 1.25, bit/s)] from ITU-T H.264 Table A-1.
    // A stream above its level's bitrate is legal to write and plays on a desktop, but a phone or TV
    // hardware decoder sized to the level can stall on it: the level must cover all three.
    const levels = [[0x28, 8192, 245760, 25e6], [0x29, 8192, 245760, 62.5e6], [0x2a, 8704, 522240, 62.5e6], [0x32, 22080, 589824, 168.75e6], [0x33, 36864, 983040, 300e6], [0x34, 36864, 2073600, 300e6]];
    const lv = levels.find(([, f, r, br]) => mbs <= f && rate <= r && bitrate <= br) || levels[levels.length - 1];
    return `avc1.6400${lv[0].toString(16).padStart(2, '0')}`;
}

/** HEVC Main profile codec string with the lowest level that covers size, rate and bitrate (ITU-T H.265
    Table A.8). Main tier up to level 5.1 (most widely decoded in hardware); past that, the high tier of the
    lowest level that fits, rather than level 6.x, which phones decode in software or not at all. */
export function hevcCodecFor(width, height, fps, bitrate = 0) {
    const ps = width * height, sr = ps * fps;
    // [level_idc, MaxLumaPs, MaxLumaSr, MaxBR main tier, MaxBR high tier (bit/s)]
    const levels = [[93, 983040, 33177600, 10e6, 0], [120, 2228224, 66846720, 12e6, 30e6], [123, 2228224, 133693440, 20e6, 50e6], [150, 8912896, 267386880, 25e6, 100e6], [153, 8912896, 534773760, 40e6, 160e6], [156, 8912896, 1069547520, 60e6, 240e6]];
    const fits = levels.filter(([, p, r]) => ps <= p && sr <= r);
    // main tier is what hardware decoders support most widely: use it up to level 5.1, then the high tier
    const main = fits.find(([lv, , , m]) => lv <= 153 && bitrate <= m);
    if (main) return `hvc1.1.6.L${main[0]}.B0`;
    const high = fits.find(([, , , , hgh]) => bitrate <= hgh);
    if (high) return `hvc1.1.6.H${high[0]}.B0`;
    return 'hvc1.1.6.H156.B0';
}

/* ---------------- licensing ---------------- */

export const LICENSE_SOURCES = {
    own: 'Made by me',
    generated: 'Generated in Cutline',
    licensed: 'Licensed (commercial)',
    personal: 'Personal use only',
    cc: 'Creative Commons',
    unknown: 'Unknown'
};

/** Whole-project licence check: the most restrictive asset decides. */
export function licenseCheck(p, { account = 'personal' } = {}) {
    const used = new Set(p.clips.map((c) => c.mediaId).filter(Boolean));
    const issues = [];
    let commercialOK = true;
    for (const id of used) {
        const m = p.media[id];
        if (!m) continue;
        const l = m.license || {};
        if (l.source === 'unknown') issues.push({ level: 'warn', media: m.name, msg: 'licence unknown — cannot confirm it may be published' });
        if (l.source === 'personal' || l.commercial === false) {
            commercialOK = false;
            if (account === 'business') issues.push({ level: 'error', media: m.name, msg: 'personal-use asset in a business-account export' });
        }
        if (l.source === 'cc' && !l.attribution) issues.push({ level: 'warn', media: m.name, msg: 'Creative Commons asset without attribution text' });
    }
    return { commercialOK, issues, verdict: commercialOK ? 'Cleared for commercial use' : 'Personal use only' };
}

/* ---------------- pre-flight ---------------- */

/**
 * Checks before export. Each finding: { level: 'error'|'warn'|'info', msg }.
 * ctx: { platform, loudness: {integrated, truePeak}, textBoxes: [{clipId, rect:[x0,y0,x1,y1]}], account }
 */
export function preflight(p, ctx = {}) {
    const out = [];
    const dur = projectDuration(p);
    if (dur <= 0) out.push({ level: 'error', msg: 'The timeline is empty.' });
    const lim = ctx.platform && DURATION_LIMITS[ctx.platform];
    if (lim && dur > lim.max) out.push({ level: 'error', msg: `${lim.label} accepts up to ${Math.round(lim.max / 60)} min; this edit is ${dur.toFixed(1)} s.` });
    const missing = p.clips.filter((c) => c.mediaId && p.media[c.mediaId] && p.media[c.mediaId].missing);
    if (missing.length) out.push({ level: 'error', msg: `${missing.length} clip(s) reference media that is not loaded — relink before exporting.` });
    const main = p.clips.filter((c) => trackById(p, c.trackId)?.kind === 'main').sort((a, b) => a.start - b.start);
    if (!p.magnetic) {
        let t = 0;
        for (const c of main) { if (c.start - t > 0.05) out.push({ level: 'warn', msg: `Gap of ${(c.start - t).toFixed(2)} s on the main track at ${t.toFixed(2)} s (renders as background).` }); t = c.start + c.duration; }
    }
    if (ctx.loudness && Number.isFinite(ctx.loudness.integrated)) {
        const L = ctx.loudness.integrated;
        if (L < (p.mix.target ?? -14) - 3) out.push({ level: 'warn', msg: `Mix is quiet (${L.toFixed(1)} LUFS); turn on normalization.` });
        if (ctx.loudness.truePeak > -0.1) out.push({ level: 'warn', msg: `True peak ${ctx.loudness.truePeak.toFixed(1)} dBTP may clip after the platform transcodes.` });
    }
    if (ctx.platform && ctx.textBoxes) {
        const [x0, y0, x1, y1] = safeRect(ctx.platform);
        for (const tb of ctx.textBoxes) {
            const [a, b, c, d] = tb.rect;
            if (a < x0 - 1e-3 || b < y0 - 1e-3 || c > x1 + 1e-3 || d > y1 + 1e-3) {
                out.push({ level: 'warn', msg: `"${tb.label}" crosses the ${SAFE_ZONES[ctx.platform]?.label || ''} safe zone (at ${tb.t.toFixed(1)} s).`, clipId: tb.clipId });
            }
        }
    }
    const lic = licenseCheck(p, { account: ctx.account });
    out.push(...lic.issues.map((i) => ({ level: i.level, msg: `${i.media}: ${i.msg}` })));
    if (!lic.commercialOK) out.push({ level: 'info', msg: 'Contains personal-use assets: the export is personal use only.' });
    if (dur > 0 && dur < 3) out.push({ level: 'info', msg: 'Under 3 s: some platforms treat very short uploads as photos or loops.' });
    if (!out.some((f) => f.level !== 'info')) out.push({ level: 'ok', msg: 'No problems found.' });
    return out;
}
