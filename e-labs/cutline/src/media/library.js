/* ============================================================
   Cutline — the in-memory media library: import, probing, decoded
   audio, images, animated GIF frames, filmstrips and waveforms.
   Original files go to IndexedDB so a project reopens offline.
   ============================================================ */

import { createMedia } from '../engine/project.js';
import { waveformPeaks, mixToMono } from '../engine/dsp.js';
import { encodeWAV, parseCube } from '../engine/formats.js';
import { parseSubtitles } from '../engine/captions.js';
import { probeMp4, sampleFrames } from './decoder.js';
import { store } from './store.js';

const AUDIO_SR = 48000;

export function kindOf(file) {
    const n = (file.name || '').toLowerCase();
    const t = file.type || '';
    if (/\.(cutline|json)$/.test(n) && (n.endsWith('.cutline') || n.includes('cutline'))) return 'project';
    if (/\.(srt|vtt)$/.test(n)) return 'subtitles';
    if (/\.cube$/.test(n)) return 'lut';
    if (/\.(ttf|otf|woff2?)$/.test(n) || t.startsWith('font/')) return 'font';
    if (t === 'image/gif' || n.endsWith('.gif')) return 'gif';
    if (t.startsWith('image/') || /\.(png|jpe?g|webp|avif|bmp|heic)$/.test(n)) return 'image';
    if (t.startsWith('audio/') || /\.(mp3|wav|m4a|aac|ogg|oga|flac|opus|weba)$/.test(n)) return 'audio';
    if (t.startsWith('video/') || /\.(mp4|mov|m4v|webm|mkv|3gp)$/.test(n)) return 'video';
    return null;
}

export class MediaLibrary {
    constructor() {
        this.urls = new Map();
        this.audio = new Map();     // id -> { channels, sr }
        this.images = new Map();    // id -> ImageBitmap
        this.gifs = new Map();      // id -> { frames: [{bmp, t0, dur}], total }
        this.probes = new Map();    // id -> probeMp4 result | null
        this.strips = new Map();    // id -> [{t, bmp}]
        this.peaks = new Map();     // id -> Float32Array (50 per second)
        this.blobs = new Map();
        this.listeners = new Set();
        this.luts = new Map();      // lut id -> parsed cube
        this.lutNames = new Map();  // lut id -> display name
    }

    on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
    emit(type, id) { this.listeners.forEach((fn) => fn(type, id)); }

    url(id) { return this.urls.get(id) || null; }

    async decodeAudio(blob) {
        try {
            const buf = await blob.arrayBuffer();
            const ctx = new OfflineAudioContext(2, 1, AUDIO_SR);
            const ab = await ctx.decodeAudioData(buf);
            const ch = [];
            for (let c = 0; c < Math.min(2, ab.numberOfChannels); c++) ch.push(ab.getChannelData(c));
            if (!ch.length || ab.length < 32) return null;
            // decodeAudioData yields silence-only channels for some video-only files
            let any = false;
            for (let i = 0; i < ch[0].length && !any; i += 97) if (Math.abs(ch[0][i]) > 1e-5) any = true;
            return { channels: ch, sr: ab.sampleRate, silent: !any };
        } catch { return null; }
    }

    async probeVideo(blob, url) {
        const probe = /\.(mp4|mov|m4v|3gp)$/i.test(blob.name || '') || /mp4|quicktime/.test(blob.type) ? await probeMp4(blob) : null;
        const v = document.createElement('video');
        v.muted = true; v.preload = 'metadata'; v.playsInline = true; v.src = url;
        const meta = await new Promise((res) => {
            v.onloadedmetadata = () => res({ duration: v.duration, width: v.videoWidth, height: v.videoHeight });
            v.onerror = () => res(null);
            setTimeout(() => res(null), 15000);
        });
        let duration = meta && Number.isFinite(meta.duration) ? meta.duration : 0;
        // MediaRecorder WebM has no duration until you seek to the end
        if (meta && !Number.isFinite(meta.duration)) {
            duration = await new Promise((res) => { v.currentTime = 1e9; v.ondurationchange = () => { if (Number.isFinite(v.duration)) res(v.duration); }; setTimeout(() => res(0), 4000); });
        }
        v.removeAttribute('src'); v.load();
        return {
            probe,
            duration,
            width: probe ? probe.width : meta ? meta.width : 0,
            height: probe ? probe.height : meta ? meta.height : 0,
            fps: probe && Number.isFinite(probe.fps) ? Math.round(probe.fps * 100) / 100 : 30,
            rotation: probe ? probe.rotationDeg : 0
        };
    }

    async decodeGif(blob) {
        if (typeof ImageDecoder === 'undefined') return null;
        try {
            const dec = new ImageDecoder({ data: blob.stream(), type: 'image/gif' });
            await dec.tracks.ready;
            const n = dec.tracks.selectedTrack.frameCount;
            const frames = [];
            let t = 0;
            for (let i = 0; i < Math.min(n, 400); i++) {
                const { image } = await dec.decode({ frameIndex: i });
                const dur = (image.duration || 100000) / 1e6;
                frames.push({ bmp: await createImageBitmap(image), t0: t, dur });
                t += dur;
                image.close();
            }
            dec.close();
            return { frames, total: t };
        } catch { return null; }
    }

    /** Import one file: returns { type, media? , payload? } */
    async importFile(file, { store: persist = true } = {}) {
        const kind = kindOf(file);
        if (!kind) return { type: 'unsupported', name: file.name };
        if (kind === 'subtitles') return { type: 'subtitles', name: file.name, cues: parseSubtitles(await file.text()) };
        if (kind === 'lut') {
            const cube = parseCube(await file.text());
            const id = 'lut_' + Math.random().toString(36).slice(2, 9);
            this.luts.set(id, cube);
            this.lutNames.set(id, cube.title || file.name.replace(/\.cube$/i, ''));
            await store.set('lut:' + id, { name: file.name.replace(/\.cube$/i, ''), text: await file.text() });
            return { type: 'lut', id, name: cube.title || file.name.replace(/\.cube$/i, '') };
        }
        if (kind === 'font') {
            const name = file.name.replace(/\.(ttf|otf|woff2?)$/i, '');
            const face = new FontFace(name, await file.arrayBuffer());
            await face.load();
            document.fonts.add(face);
            await store.set('font:' + name, file);
            return { type: 'font', name };
        }
        if (kind === 'project') return { type: 'project', json: JSON.parse(await file.text()) };
        const m = createMedia({ name: file.name, kind, mime: file.type, size: file.size });
        await this.attach(m, file);
        if (persist) { await store.putMedia(m.id, file, { name: m.name, kind }); m.stored = true; }
        return { type: 'media', media: m };
    }

    /** Wire an in-memory blob to a media record (import and reopen). */
    async attach(m, blob) {
        this.blobs.set(m.id, blob);
        if (!this.urls.has(m.id)) this.urls.set(m.id, URL.createObjectURL(blob));
        const url = this.urls.get(m.id);
        if (m.kind === 'video') {
            const info = await this.probeVideo(blob, url);
            this.probes.set(m.id, info.probe);
            Object.assign(m, { duration: info.duration, width: info.width, height: info.height, fps: info.fps, rotation: info.rotation });
            const a = await this.decodeAudio(blob);
            if (a && !a.silent) { this.audio.set(m.id, a); m.hasAudio = true; this.peaks.set(m.id, waveformPeaks(mixToMono(a.channels), Math.max(1, Math.round((a.channels[0].length / a.sr) * 50)))); }
            else m.hasAudio = false;
            this.filmstrip(m);
        } else if (m.kind === 'audio') {
            const a = await this.decodeAudio(blob);
            if (!a) throw new Error(`Could not decode audio in ${m.name}`);
            this.audio.set(m.id, a);
            m.hasAudio = true;
            m.duration = a.channels[0].length / a.sr;
            this.peaks.set(m.id, waveformPeaks(mixToMono(a.channels), Math.max(1, Math.round(m.duration * 50))));
        } else if (m.kind === 'image') {
            const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
            this.images.set(m.id, bmp);
            m.width = bmp.width; m.height = bmp.height; m.duration = 0;
            this.strips.set(m.id, [{ t: 0, bmp }]);
        } else if (m.kind === 'gif') {
            const g = await this.decodeGif(blob);
            if (g && g.frames.length) {
                this.gifs.set(m.id, g);
                m.width = g.frames[0].bmp.width; m.height = g.frames[0].bmp.height; m.duration = g.total;
                this.strips.set(m.id, [{ t: 0, bmp: g.frames[0].bmp }]);
            } else {
                const bmp = await createImageBitmap(blob);
                this.images.set(m.id, bmp);
                m.kind = 'image'; m.width = bmp.width; m.height = bmp.height;
                this.strips.set(m.id, [{ t: 0, bmp }]);
            }
        }
        m.missing = false;
        this.emit('attached', m.id);
        return m;
    }

    /** Reopen: load every media blob a project needs from IndexedDB. */
    async restore(p, onProgress) {
        const ids = Object.keys(p.media);
        let k = 0;
        for (const id of ids) {
            const m = p.media[id];
            if (this.blobs.has(id)) { k++; continue; }
            const rec = await store.getMedia(id).catch(() => null);
            if (rec && rec.blob) {
                try { await this.attach(m, rec.blob); } catch (e) { console.warn(e); m.missing = true; }
            } else m.missing = true;
            onProgress && onProgress(++k, ids.length);
        }
        const luts = new Set(p.clips.map((c) => c.grade && c.grade.lut && c.grade.lut.id).filter(Boolean));
        for (const id of luts) if (!this.luts.has(id)) { const r = await store.get('lut:' + id); if (r) { this.luts.set(id, parseCube(r.text)); this.lutNames.set(id, r.name); } }
    }

    async relink(m, file) {
        await this.attach(m, file);
        await store.putMedia(m.id, file, { name: file.name, kind: m.kind });
    }

    /** Register generated audio (music, SFX, TTS, voiceover) as media. */
    async addGeneratedAudio(channels, sr, name, license) {
        const wav = encodeWAV(channels, sr);
        const blob = new Blob([wav], { type: 'audio/wav' });
        Object.defineProperty(blob, 'name', { value: name + '.wav' });
        const m = createMedia({ name, kind: 'audio', mime: 'audio/wav', size: blob.size, license: { source: 'generated', commercial: true, platforms: ['all'], attribution: '', note: '', ...(license || {}) } });
        this.blobs.set(m.id, blob);
        this.urls.set(m.id, URL.createObjectURL(blob));
        this.audio.set(m.id, { channels, sr });
        m.hasAudio = true;
        m.duration = channels[0].length / sr;
        this.peaks.set(m.id, waveformPeaks(mixToMono(channels), Math.max(1, Math.round(m.duration * 50))));
        await store.putMedia(m.id, blob, { name: m.name, kind: 'audio' });
        m.stored = true;
        return m;
    }

    async addBlobMedia(blob, name, kind) {
        Object.defineProperty(blob, 'name', { value: name, configurable: true });
        const m = createMedia({ name, kind, mime: blob.type, size: blob.size });
        await this.attach(m, blob);
        await store.putMedia(m.id, blob, { name, kind });
        m.stored = true;
        return m;
    }

    /** Filmstrip thumbnails, in the background. */
    async filmstrip(m) {
        if (this.strips.has(m.id) || !m.duration) return;
        this.strips.set(m.id, []);
        const n = Math.min(48, Math.max(2, Math.ceil(m.duration / 1.5)));
        const out = this.strips.get(m.id);
        try {
            for await (const fr of sampleFrames({ probe: this.probes.get(m.id), url: this.url(m.id), duration: m.duration, fps: n / m.duration, width: 112 })) {
                const img = new ImageData(new Uint8ClampedArray(fr.rgba), fr.w, fr.h);
                out.push({ t: fr.t, bmp: await createImageBitmap(img) });
                if (out.length === 1 || out.length % 6 === 0) this.emit('strip', m.id);
            }
        } catch (e) { console.warn('filmstrip', e); }
        this.emit('strip', m.id);
    }

    thumb(id) { const s = this.strips.get(id); return s && s.length ? s[0].bmp : null; }

    stripAt(id, t) {
        const s = this.strips.get(id);
        if (!s || !s.length) return null;
        let best = s[0];
        for (const x of s) if (x.t <= t + 1e-6) best = x;
        return best.bmp;
    }

    gifFrame(id, t) {
        const g = this.gifs.get(id);
        if (!g) return null;
        const tt = g.total > 0 ? ((t % g.total) + g.total) % g.total : 0;
        let k = 0;
        for (let i = 0; i < g.frames.length; i++) if (g.frames[i].t0 <= tt) k = i;
        return { bmp: g.frames[k].bmp, index: k };
    }

    getAudio(id) { return this.audio.get(id) || null; }

    release(id) {
        const u = this.urls.get(id);
        if (u) URL.revokeObjectURL(u);
        this.urls.delete(id); this.audio.delete(id); this.images.delete(id); this.gifs.delete(id);
        this.strips.delete(id); this.peaks.delete(id); this.blobs.delete(id); this.probes.delete(id);
    }
}
