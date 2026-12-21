import { group, check, checkNear } from './harness.mjs';
import { createProject, createClip, createMedia } from '../src/engine/project.js';
import { addTrack, placeClip, insertOnMain } from '../src/engine/timeline.js';
import { mixProject, renderClipSource, applyClipGain, VOICE_FX, voiceFx, stageAKey } from '../src/engine/mixer.js';
import { measureLoudness } from '../src/engine/loudness.js';
import { rmsEnvelope } from '../src/engine/dsp.js';
import { History } from '../src/engine/history.js';
import { fillBeatTemplate, slotDurations, BEAT_TEMPLATES, placeTextTemplate, TEXT_TEMPLATES, projectToTemplate, projectFromTemplate, applyCaptionPreset } from '../src/engine/templates.js';
import { toFCPXML } from '../src/engine/fcpxml.js';
import { preflight, licenseCheck, safeRect, outputSize, avcCodecFor, hevcCodecFor, recommendedBitrate, SAFE_ZONES, EXPORT_PRESETS } from '../src/engine/platform.js';
import { EFFECTS, TRANSITIONS, LOOKS, CAPTION_PRESETS, TEXT_PRESETS } from '../src/engine/catalog.js';
import { defaultCaptionStyle } from '../src/engine/project.js';

const SR = 48000;
const tone = (f, sec, amp = 0.3, sr = SR) => Float32Array.from({ length: Math.round(sec * sr) }, (_, i) => amp * Math.sin((2 * Math.PI * f * i) / sr));
const rms = (x, a = 0, b = x.length) => { let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return Math.sqrt(s / Math.max(1, b - a)); };

function setup() {
    const p = createProject();
    p.mix.normalize = false;
    const voice = createMedia({ id: 'm_voice', kind: 'video', duration: 6, hasAudio: true });
    const music = createMedia({ id: 'm_music', kind: 'audio', duration: 10, hasAudio: true });
    p.media[voice.id] = voice; p.media[music.id] = music;
    const audio = {
        m_voice: { channels: [tone(220, 6, 0.2)], sr: 44100 },
        m_music: { channels: [tone(880, 10, 0.2), tone(880, 10, 0.2)], sr: SR }
    };
    // voice speaks only between 2 and 4 s of its source
    const v = audio.m_voice.channels[0];
    for (let i = 0; i < v.length; i++) { const t = i / 44100; if (t < 2 || t > 4) v[i] = 0; }
    const vc = createClip('video', { mediaId: 'm_voice', in: 0, out: 6, duration: 6 });
    insertOnMain(p, [vc]);
    const mc = createClip('audio', { mediaId: 'm_music', in: 0, out: 6, duration: 6 });
    placeClip(p, mc, 0, p.tracks.find((t) => t.kind === 'audio').id);
    return { p, audio, vc, mc, get: (id) => audio[id] || null };
}

export default function run() {
    group('mixer');
    {
        const { p, get, vc, mc } = setup();
        const out = mixProject(p, get);
        check('mix length covers the timeline', out.channels[0].length === 6 * SR);
        const L = out.channels[0];
        // in 0..2 s only music (880 Hz, amplitude 0.2); in 2..4 both
        checkNear('music alone at unity', rms(L, 0.5 * SR, 1.5 * SR), 0.2 / Math.SQRT2, 0.004);
        checkNear('voice + music sum (incoherent tones)', rms(L, 2.5 * SR, 3.5 * SR), Math.sqrt(0.02 + 0.02), 0.006);

        const trackA = p.tracks.find((t) => t.kind === 'audio');
        trackA.muted = true;
        const muted = mixProject(p, get);
        checkNear('muting the music track leaves silence before the voice', rms(muted.channels[0], 0.5 * SR, 1.5 * SR), 0, 1e-6);
        trackA.muted = false;
        trackA.solo = true;
        const solo = mixProject(p, get);
        checkNear('solo drops other tracks', rms(solo.channels[0], 2.5 * SR, 3.5 * SR), 0.2 / Math.SQRT2, 0.004);
        trackA.solo = false;

        mc.audio.pan = 1;
        const panned = mixProject(p, get);
        check('hard right pan empties the left channel of music', rms(panned.channels[0], 0.5 * SR, 1.5 * SR) < 1e-6 && Math.abs(rms(panned.channels[1], 0.5 * SR, 1.5 * SR) - 0.2) < 0.004); // constant-power: +3 dB on the side it goes to
        mc.audio.pan = 0;

        mc.audio.volume = 0.5;
        const half = mixProject(p, get);
        checkNear('clip volume 0.5 = -6 dB', rms(half.channels[0], 0.5 * SR, 1.5 * SR), 0.1 / Math.SQRT2, 0.003);
        mc.audio.volume = 1;

        mc.keyframes['audio.volume'] = [{ t: 0, v: 0, ease: 'linear' }, { t: 1, v: 1, ease: 'linear' }];
        const kf = mixProject(p, get);
        check('volume keyframes ramp up', rms(kf.channels[0], 0, 0.2 * SR) < rms(kf.channels[0], 0.8 * SR, 1 * SR) * 0.4);
        mc.keyframes = {};

        p.mix.ducking.enabled = true;
        p.mix.ducking.amount = 12;
        const cache = new Map();
        const ducked = mixProject(p, get, { cache });
        // isolate music: mute voice by testing the left channel during voice minus voice part
        const musicOnly = mixProject({ ...p, tracks: p.tracks.map((t) => (t.kind === 'main' ? { ...t, muted: true } : t)) }, get);
        check('ducking needs a voice to act on (music alone is not ducked)', Math.abs(rms(musicOnly.channels[0], 2.5 * SR, 3.5 * SR) - 0.2 / Math.SQRT2) < 0.004);
        // measure ducked music in the voice window via the 880 Hz component: subtract voice
        const vOnly = mixProject({ ...p, tracks: p.tracks.map((t) => (t.kind === 'audio' ? { ...t, muted: true } : t)) }, get);
        const diff = new Float32Array(ducked.channels[0].length);
        for (let i = 0; i < diff.length; i++) diff[i] = ducked.channels[0][i] - vOnly.channels[0][i];
        const duckDb = 20 * Math.log10(rms(diff, 2.8 * SR, 3.6 * SR) / (0.2 / Math.SQRT2));
        checkNear('music ducks by the set amount under voice', duckDb, -12, 0.8);
        checkNear('music back to full well after the voice stops', rms(diff, 5.2 * SR, 5.9 * SR), 0.2 / Math.SQRT2, 0.006);
        check('stage-A cache filled', cache.size === 2);
        mixProject(p, get, { cache });
        check('cache reused (same keys)', cache.size === 2);
        mc.audio.volume = 0.7;
        const before = [...cache.keys()].join('|');
        mixProject(p, get, { cache });
        check('volume change does not invalidate stage A', [...cache.keys()].join('|') === before);
        p.mix.ducking.enabled = false;

        p.mix.normalize = true;
        p.mix.target = -14;
        const norm = mixProject(p, get);
        const Lm = measureLoudness(norm.channels, SR);
        checkNear('normalized to -14 LUFS', Lm.integrated, -14, 0.5);
        check('sample peak under the ceiling', norm.channels[0].reduce((m, v) => Math.max(m, Math.abs(v)), 0) <= Math.pow(10, -1.5 / 20) + 1e-3);
        p.mix.normalize = false;

        // speed 2x with pitch preserved: half the length, same pitch
        const c2 = createClip('audio', { mediaId: 'm_music', in: 0, out: 4, duration: 2, speed: { mode: 'constant', value: 2, points: null, preservePitch: true } });
        const s2 = renderClipSource(c2, get('m_music'), SR);
        check('2x clip renders its timeline length', s2[0].length === 2 * SR);
        const zc = (x) => { let n = 0; for (let i = 1; i < x.length; i++) if ((x[i - 1] < 0) !== (x[i] < 0)) n++; return n / 2 / (x.length / SR); };
        checkNear('pitch preserved at 2x', zc(s2[0].subarray(4000, s2[0].length - 4000)), 880, 12);
        c2.speed.preservePitch = false;
        const s3 = renderClipSource(c2, get('m_music'), SR);
        checkNear('varispeed doubles the pitch', zc(s3[0].subarray(4000, s3[0].length - 4000)), 1760, 20);
        c2.reverse = true; c2.speed.value = 1; c2.duration = 4;
        const s4 = renderClipSource(c2, get('m_music'), SR);
        check('reverse renders the right length', s4[0].length === 4 * SR);

        const fades = applyClipGain({ audio: { volume: 1, pan: 0, fadeIn: 0.5, fadeOut: 0.5 }, keyframes: {} }, [tone(440, 2, 0.5), tone(440, 2, 0.5)], SR);
        check('fades start and end in silence', Math.abs(fades[0][0]) < 1e-6 && Math.abs(fades[0][fades[0].length - 1]) < 0.01);
        check('every voice effect renders the right length', Object.keys(VOICE_FX).every((k) => voiceFx([tone(300, 0.5), tone(300, 0.5)], SR, k)[0].length === SR / 2));
        check('stage-A key ignores volume', (() => { const a = stageAKey(vc); vc.audio.volume = 0.3; const b = stageAKey(vc); vc.audio.volume = 1; return a === b; })());
        check('detached video audio is silent', (() => { vc.audio.detached = true; const o = mixProject(p, get); vc.audio.detached = false; return rms(o.channels[0], 2.5 * SR, 3.5 * SR) < 0.15; })());
    }

    group('history (undo/redo)');
    {
        const h = new History(3);
        h.push('s0', 'a', null, 0); h.push('s1', 'b', null, 1); h.push('s2', 'c', null, 2); h.push('s3', 'd', null, 3);
        check('limit drops the oldest', h.undoStack.length === 3 && h.undoStack[0].snapshot === 's1');
        const u = h.undo('s4');
        check('undo returns the previous snapshot', u.snapshot === 's3' && h.canRedo);
        const r = h.redo('s3');
        check('redo returns the undone state', r.snapshot === 's4');
        const h2 = new History();
        h2.push('x0', 'drag', 'vol', 1000); h2.push('x1', 'drag', 'vol', 1300); h2.push('x2', 'drag', 'vol', 1600);
        check('slider drag coalesces into one step', h2.undoStack.length === 1 && h2.undoStack[0].snapshot === 'x0');
        h2.push('x3', 'drag', 'vol', 5000);
        check('a pause starts a new step', h2.undoStack.length === 2);
        h2.push('y', 'other', null, 5100);
        h2.undo('z');
        h2.push('w', 'new', null, 5200);
        check('a new edit clears redo', !h2.canRedo);
    }

    group('templates');
    {
        const beats = Array.from({ length: 64 }, (_, i) => 0.25 + i * 0.5);
        const d = slotDurations([1], 4, beats);
        check('slots follow the beat grid', d.length === 4 && d.every((x) => Math.abs(x - 0.5) < 1e-9));
        const d2 = slotDurations([4, 2], 3, null, 120);
        check('no music: 120 BPM grid', Math.abs(d2[0] - 2) < 1e-9 && Math.abs(d2[1] - 1) < 1e-9 && Math.abs(d2[2] - 2) < 1e-9);
        const p = createProject();
        const a = createMedia({ id: 'mA', kind: 'video', duration: 3 });
        const b = createMedia({ id: 'mB', kind: 'image' });
        p.media.mA = a; p.media.mB = b;
        const made = fillBeatTemplate(p, 'everyTwo', ['mA', 'mB'], beats);
        check('beat template makes its slots', made.length === BEAT_TEMPLATES.everyTwo.slots);
        const main = p.clips.filter((c) => c.trackId === 't_main').sort((x, y) => x.start - y.start);
        check('slot cuts land on beats (frame-snapped)', main.every((c) => beats.some((bt) => Math.abs(bt - 0.25 - c.start) < 1 / 30 + 1e-6)), main.map((c) => c.start.toFixed(3)).join(','));
        const tx = placeTextTemplate(p, 'lowerThird', 1);
        check('text template places its items', tx.length === TEXT_TEMPLATES.lowerThird.items.length && tx.every((c) => c.kind === 'text' && c.start === 1));
        const tpl = projectToTemplate(p, 'Mine');
        check('template strips media', Object.keys(tpl.project.media).length === 0 && tpl.slots === 2);
        const m1 = createMedia({ id: 'n1', kind: 'video', duration: 10 }), m2 = createMedia({ id: 'n2', kind: 'video', duration: 10 });
        const q = projectFromTemplate(tpl, [m1, m2]);
        check('template refills slots in order', q.clips.filter((c) => c.mediaId === 'n1').length > 0 && q.clips.filter((c) => c.mediaId === 'n2').length > 0);
        check('template keeps its text', q.clips.filter((c) => c.kind === 'text').length === tx.length);
        const st = applyCaptionPreset(defaultCaptionStyle(), 'one-word');
        check('caption preset applies', st.maxWords === 1 && st.preset === 'one-word');
    }

    group('interchange, publishing, catalogue');
    {
        const { p } = setup();
        p.media.m_voice.name = 'take one.mp4';
        p.media.m_music.name = 'song.wav';
        const tc = createClip('text', { duration: 2 });
        tc.text.content = 'Hello & <world>';
        placeClip(p, tc, 1);
        p.markers.push({ id: 'mk', t: 3, label: 'Beat drop', color: '#22d3d1' });
        const xml = toFCPXML(p);
        check('FCPXML has its version and both assets', xml.includes('<fcpxml version="1.10">') && (xml.match(/<asset /g) || []).length === 2);
        check('FCPXML escapes text', xml.includes('Hello &amp; &lt;world&gt;'));
        check('FCPXML times are frame rationals', /duration="180\/30s"/.test(xml));
        check('connected audio on a negative lane', /lane="-\d+"/.test(xml));
        check('marker carried', xml.includes('Beat drop'));
        let depth = 0, ok = true;
        for (const m of xml.matchAll(/<(\/?)([a-z-]+)[^>]*?(\/?)>/g)) { if (m[1]) depth--; else if (!m[3]) depth++; if (depth < 0) ok = false; }
        check('FCPXML tags balance', ok && depth === 0);

        const r = safeRect('tiktok');
        check('TikTok safe rect from the cited figures', Math.abs(r[1] - 108 / 1920) < 1e-9 && Math.abs(r[3] - (1 - 320 / 1920)) < 1e-9);
        check('every safe zone cites a source', Object.values(SAFE_ZONES).every((z) => z.source && z.url));
        const pre = preflight(p, { platform: 'shorts', textBoxes: [{ clipId: 'x', rect: [0.4, 0.9, 0.6, 0.95], label: 'Low text', t: 1 }] });
        check('pre-flight flags text in the bottom UI', pre.some((f) => f.level === 'warn' && /safe zone/.test(f.msg)));
        p.media.m_music.license = { source: 'personal', commercial: false };
        const lic = licenseCheck(p, { account: 'business' });
        check('one personal-use asset makes the export personal-only', !lic.commercialOK && lic.issues.some((i) => i.level === 'error'));
        const long = createProject();
        long.clips.push(Object.assign(createClip('color'), { trackId: 't_main', start: 0, duration: 200 }));
        check('duration over the Shorts limit is an error', preflight(long, { platform: 'shorts' }).some((f) => f.level === 'error'));
        const s = outputSize('9:16', 1080);
        check('1080p vertical is 1080x1920', s.width === 1080 && s.height === 1920);
        check('4:5 at 1080 is 1080x1350', outputSize('4:5', 1080).height === 1350);
        check('16:9 at 1080 is 1920x1080', outputSize('16:9', 1080).width === 1920);
        check('H.264 level 4.0 for 1080p30', avcCodecFor(1080, 1920, 30) === 'avc1.640028');
        check('H.264 level 4.2 for 1080p60', avcCodecFor(1080, 1920, 60) === 'avc1.64002a');
        check('H.264 level 5.1+ for 4K30', ['avc1.640033', 'avc1.640034'].includes(avcCodecFor(2160, 3840, 30)));
        check('H.264 level rises with bitrate (40 Mbps 1080p30 is past level 4.0)', avcCodecFor(1080, 1920, 30, 40e6) === 'avc1.640029' && avcCodecFor(1080, 1920, 30, 16e6) === 'avc1.640028');
        check('H.264 level covers the recommended bitrate at every preset size', [[1080, 1920, 30], [1080, 1920, 60], [2160, 3840, 30], [2160, 3840, 60], [720, 1280, 30]].every(([w, hh, f]) => { const br = recommendedBitrate(w, hh, f); const lv = parseInt(avcCodecFor(w, hh, f, br).slice(-2), 16); const cap = { 0x28: 25e6, 0x29: 62.5e6, 0x2a: 62.5e6, 0x32: 168.75e6, 0x33: 300e6, 0x34: 300e6 }[lv]; return br <= cap; }));
        check('HEVC level 4 for 1080p30, 4.1 for 1080p60 or a higher bitrate, 5.0 for 4K30, 5.1 for 4K60', hevcCodecFor(1080, 1920, 30, 10e6) === 'hvc1.1.6.L120.B0' && hevcCodecFor(1080, 1920, 30, 16e6) === 'hvc1.1.6.L123.B0' && hevcCodecFor(1080, 1920, 60, 20e6) === 'hvc1.1.6.L123.B0' && hevcCodecFor(2160, 3840, 30, 20e6) === 'hvc1.1.6.L150.B0' && hevcCodecFor(2160, 3840, 60, 35e6) === 'hvc1.1.6.L153.B0');
        check('HEVC prefers main tier up to level 5.1, then the high tier of the lowest fitting level (4K30 at 64 Mbps: H150, not level 6.2)', hevcCodecFor(2160, 3840, 30, 64e6) === 'hvc1.1.6.H150.B0' && hevcCodecFor(1080, 1920, 30, 40e6) === 'hvc1.1.6.L153.B0');
        check('bitrate grows with pixels and fps', recommendedBitrate(2160, 3840, 30) > recommendedBitrate(1080, 1920, 30) && recommendedBitrate(1080, 1920, 60) > recommendedBitrate(1080, 1920, 30));
        check('every export preset maps to a size', Object.values(EXPORT_PRESETS).every((e) => outputSize(e.aspect, e.resolution).width > 0));
        check('catalogue sizes', Object.keys(EFFECTS).length >= 30 && Object.keys(TRANSITIONS).length >= 25 && Object.keys(LOOKS).length >= 12);
        check('caption and text presets present', Object.keys(CAPTION_PRESETS).length >= 6 && Object.keys(TEXT_PRESETS).length >= 8);
    }
}
