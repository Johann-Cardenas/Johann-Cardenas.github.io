/* ============================================================
   Cutline — audio: the master clock, playback of the mix, meters,
   voiceover recording with count-in, and analysis requests that run
   in the mixing worker.
   ============================================================ */

export class AudioEngine {
    constructor(lib) {
        this.lib = lib;
        this.ctx = null;
        this.worker = new Worker(new URL('./mix-worker.js', import.meta.url), { type: 'module' });
        this.sent = new Set();
        this.seq = 0;
        this.pending = new Map();
        this.mix = null;       // { buffer, env, gainDb, report }
        this.playing = false;
        this.startedAt = 0;
        this.offset = 0;
        this.rate = 1;          // shuttle speed (J/K/L): the clock runs at it; below 0 it runs backwards, silent
        this.perfStart = 0;
        this.listeners = new Set();
        this.worker.onmessage = (e) => this.onWorker(e.data);
        this.worker.onerror = (e) => console.error('mix worker', e.message || e);
        this.mixTimer = null;
        this.mixVersion = 0;
        this.volume = 1;
    }

    on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
    emit(type, data) { this.listeners.forEach((fn) => fn(type, data)); }

    ensureCtx() {
        if (!this.ctx) {
            const Ctx = window.AudioContext || window.webkitAudioContext;
            this.ctx = new Ctx({ sampleRate: 48000, latencyHint: 'interactive' });
            this.gain = this.ctx.createGain();
            this.analyserL = this.ctx.createAnalyser(); this.analyserR = this.ctx.createAnalyser();
            this.analyserL.fftSize = this.analyserR.fftSize = 1024;
            this.split = this.ctx.createChannelSplitter(2);
            this.gain.connect(this.ctx.destination);
            this.gain.connect(this.split);
            this.split.connect(this.analyserL, 0); this.split.connect(this.analyserR, 1);
        }
        if (this.ctx.state === 'suspended') this.ctx.resume();
        return this.ctx;
    }

    sendMedia(id) {
        if (this.sent.has(id)) return;
        const a = this.lib.getAudio(id);
        if (!a) return;
        this.sent.add(id);
        this.worker.postMessage({ type: 'media', id, channels: a.channels.map((c) => c.slice()), sr: a.sr });
    }

    onWorker(m) {
        const cb = this.pending.get(m.seq);
        if (cb) { this.pending.delete(m.seq); cb(m); return; }
        if (m.type === 'error') console.error('mix worker:', m.message, m.stack);
    }

    call(msg) {
        const seq = ++this.seq;
        return new Promise((res, rej) => {
            this.pending.set(seq, (m) => (m.type === 'error' ? rej(new Error(m.message)) : res(m)));
            this.worker.postMessage({ ...msg, seq });
        });
    }

    /** Re-mix after an edit (debounced). */
    requestMix(p, duration, delay = 140) {
        clearTimeout(this.mixTimer);
        const v = ++this.mixVersion;
        this.mixTimer = setTimeout(async () => {
            for (const c of p.clips) if (c.mediaId && this.lib.getAudio(c.mediaId)) this.sendMedia(c.mediaId);
            const hasAudio = p.clips.some((c) => c.mediaId && this.lib.getAudio(c.mediaId) && (c.kind === 'audio' || c.kind === 'video'));
            if (!hasAudio) { this.mix = null; this.emit('mix', null); if (this.playing) this.restartSource(); return; }
            try {
                const r = await this.call({ type: 'mix', project: JSON.parse(JSON.stringify(p)), duration: Math.max(duration, 0.1) });
                if (v !== this.mixVersion) return;
                const ctx = this.ensureCtxQuiet();
                const buffer = ctx.createBuffer(2, r.channels[0].length, r.sr);
                buffer.copyToChannel(r.channels[0], 0); buffer.copyToChannel(r.channels[1], 1);
                this.mix = { buffer, env: r.env, gainDb: r.gainDb, before: r.before, ms: r.ms };
                this.emit('mix', this.mix);
                if (this.playing) this.restartSource();
            } catch (e) { console.error(e); this.emit('error', e.message); }
        }, delay);
    }

    /** A context that may stay suspended until a user gesture. */
    ensureCtxQuiet() {
        if (!this.ctx) {
            const Ctx = window.AudioContext || window.webkitAudioContext;
            this.ctx = new Ctx({ sampleRate: 48000, latencyHint: 'interactive' });
            this.gain = this.ctx.createGain();
            this.analyserL = this.ctx.createAnalyser(); this.analyserR = this.ctx.createAnalyser();
            this.analyserL.fftSize = this.analyserR.fftSize = 1024;
            this.split = this.ctx.createChannelSplitter(2);
            this.gain.connect(this.ctx.destination);
            this.gain.connect(this.split);
            this.split.connect(this.analyserL, 0); this.split.connect(this.analyserR, 1);
        }
        return this.ctx;
    }

    /** Envelope lookup for audio-reactive effects. */
    env(T, band = 'level') {
        const e = this.mix && this.mix.env && this.mix.env[band];
        if (!e) return 0;
        const i = Math.round(T * 60);
        return i >= 0 && i < e.length ? e[i] : 0;
    }

    play(T) {
        const ctx = this.ensureCtx();
        this.playing = true;
        this.anchor(T);
        this.startSource(T);
    }

    /** Re-base the clock at timeline T on whichever clock is live now. */
    anchor(T) {
        this.offset = T;
        this.perfStart = performance.now();
        this.onCtx = !!(this.ctx && this.ctx.state === 'running');
        this.startedAt = this.ctx ? this.ctx.currentTime : 0;
    }

    startSource(T) {
        this.stopSource();
        if (!this.mix || !this.mix.buffer || T >= this.mix.buffer.duration) return;
        const ctx = this.ctx;
        const s = ctx.createBufferSource();
        s.buffer = this.mix.buffer;
        if (this.rate <= 0) return;      // reverse shuttle plays no sound
        s.playbackRate.value = this.rate;
        s.connect(this.gain);
        s.start(0, Math.max(0, T));
        this.src = s;
    }

    restartSource() {
        if (!this.playing) return;
        const T = this.time();
        this.anchor(T);
        this.startSource(T);
    }

    stopSource() { if (this.src) { try { this.src.stop(); } catch { /* */ } this.src.disconnect(); this.src = null; } }

    pause() { const T = this.time(); this.playing = false; this.stopSource(); this.offset = T; return T; }

    /** Master clock: the audio hardware clock when playing. */
    time() {
        if (!this.playing) return this.offset;
        const running = !!(this.ctx && this.ctx.state === 'running');
        // The context resumes asynchronously (autoplay policy). Its currentTime
        // was frozen while suspended, so switching clocks without re-anchoring
        // made the playhead jump on the first play after load.
        if (running !== this.onCtx) {
            const T = this.offset + this.rate * (this.onCtx ? this.ctx.currentTime - this.startedAt : (performance.now() - this.perfStart) / 1000);
            this.anchor(T);
            if (running && this.mix) this.startSource(T);   // the source started while silent: restart it in sync
        }
        if (this.onCtx) return this.offset + this.rate * (this.ctx.currentTime - this.startedAt);
        return this.offset + this.rate * ((performance.now() - this.perfStart) / 1000);
    }

    /** Change the shuttle speed without a jump: re-base the clock where it is now. */
    setRate(r) {
        if (r === this.rate) return;
        if (!this.playing) { this.rate = r; return; }
        const T = this.time();
        this.rate = r;
        this.anchor(T);
        this.startSource(T);
    }

    setVolume(v) { this.volume = v; if (this.gain) this.gain.gain.value = v; }

    levels() {
        if (!this.analyserL) return [0, 0];
        const a = new Float32Array(this.analyserL.fftSize);
        const out = [];
        for (const an of [this.analyserL, this.analyserR]) {
            an.getFloatTimeDomainData(a);
            let pk = 0;
            for (let i = 0; i < a.length; i++) pk = Math.max(pk, Math.abs(a[i]));
            out.push(pk);
        }
        return out;
    }

    /** Play raw channels (generated music / SFX previews). */
    playBuffer(channels, sr) { return this.audition(null, 0, { channels, sr }); }

    /** Short preview of one media item (library audition). */
    audition(id, from = 0, raw = null) {
        const a = raw || this.lib.getAudio(id);
        if (!a) return null;
        const ctx = this.ensureCtx();
        this.stopAudition();
        const b = ctx.createBuffer(a.channels.length, a.channels[0].length, a.sr);
        a.channels.forEach((c, i) => b.copyToChannel(c, i));
        const s = ctx.createBufferSource();
        s.buffer = b; s.connect(ctx.destination); s.start(0, from);
        this.aud = s;
        s.onended = () => { if (this.aud === s) this.aud = null; this.emit('audition-end', id); };
        return s;
    }
    stopAudition() { if (this.aud) { try { this.aud.stop(); } catch { /* */ } this.aud = null; } }

    async analyze(id, opts = {}) { this.sendMedia(id); return this.call({ type: 'analyze', id, ...opts }); }
    async silence(id, opts = {}) { this.sendMedia(id); return this.call({ type: 'silence', id, opts }); }
    async report(p, duration) {
        for (const c of p.clips) if (c.mediaId && this.lib.getAudio(c.mediaId)) this.sendMedia(c.mediaId);
        return this.call({ type: 'mix', project: JSON.parse(JSON.stringify(p)), duration, normalize: false, report: true }); // the raw mix: the reading the user acts on
    }
    async fullMix(p, duration, normalize) {
        for (const c of p.clips) if (c.mediaId && this.lib.getAudio(c.mediaId)) this.sendMedia(c.mediaId);
        return this.call({ type: 'mix', project: JSON.parse(JSON.stringify(p)), duration, normalize, report: true });
    }
}

/* ---------------- voiceover ---------------- */

export class VoiceRecorder {
    constructor(engine) { this.engine = engine; this.stream = null; this.rec = null; }

    async open() {
        this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } });
        const ctx = this.engine.ensureCtx();
        this.srcNode = ctx.createMediaStreamSource(this.stream);
        this.an = ctx.createAnalyser(); this.an.fftSize = 1024;
        this.srcNode.connect(this.an);
        this.monitorGain = ctx.createGain(); this.monitorGain.gain.value = 0;
        this.srcNode.connect(this.monitorGain); this.monitorGain.connect(ctx.destination);
        return this.stream;
    }

    level() {
        if (!this.an) return 0;
        const a = new Float32Array(this.an.fftSize);
        this.an.getFloatTimeDomainData(a);
        let pk = 0; for (const v of a) pk = Math.max(pk, Math.abs(v));
        return pk;
    }

    setMonitor(on) { if (this.monitorGain) this.monitorGain.gain.value = on ? 1 : 0; }

    /** Count-in: n clicks at the given tempo, resolves when the last one ends. */
    countIn(n = 3, bpm = 100) {
        const ctx = this.engine.ensureCtx();
        const t0 = ctx.currentTime + 0.05, dt = 60 / bpm;
        for (let i = 0; i < n; i++) {
            const o = ctx.createOscillator(), g = ctx.createGain();
            o.frequency.value = i === n - 1 ? 1320 : 880;
            g.gain.setValueAtTime(0.0001, t0 + i * dt);
            g.gain.exponentialRampToValueAtTime(0.3, t0 + i * dt + 0.005);
            g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * dt + 0.09);
            o.connect(g); g.connect(ctx.destination); o.start(t0 + i * dt); o.stop(t0 + i * dt + 0.1);
        }
        return new Promise((r) => setTimeout(r, (n * dt + 0.05) * 1000));
    }

    start() {
        const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg'].find((t) => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || '';
        this.chunks = [];
        this.rec = new MediaRecorder(this.stream, mime ? { mimeType: mime } : undefined);
        this.rec.ondataavailable = (e) => { if (e.data.size) this.chunks.push(e.data); };
        this.rec.start(250);
        this.t0 = performance.now();
    }

    stop() {
        return new Promise((res) => {
            if (!this.rec) return res(null);
            this.rec.onstop = () => res(new Blob(this.chunks, { type: this.rec.mimeType || 'audio/webm' }));
            this.rec.stop();
        });
    }

    close() {
        if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
        if (this.srcNode) this.srcNode.disconnect();
        if (this.monitorGain) this.monitorGain.disconnect();
        this.stream = null;
    }
}
