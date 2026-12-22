/* ============================================================
   Cutline — the WebGL2 compositor. Executes a frame plan
   (engine/frameplan.js); decides nothing about timing itself.

   Per layer: layer shader into a canvas-sized target (transform,
   crop, lens, uv effects, grade, colour effects, key, mask, cutout),
   then any multi-pass effects, then a blend pass onto the
   accumulator (ping-pong, so every W3C blend mode is exact).
   ============================================================ */

import { createGL, Program, Target, makeTexture } from './gl.js';
import { VERT, LAYER_FRAG, BLEND_FRAG, TRANSITION_FRAG, POST_FRAG, BG_FRAG, OUT_FRAG, FX_CODE, TR_CODE, BM_CODE, POST_CODE } from './shaders.js';
import { rasterize, rasterKey, rasterMedia } from './raster.js';
import { fitSize, layerH, mat3inv } from '../engine/geometry.js';
import { curveLUT } from '../engine/vision.js';
import { cubeToRGBA8 } from '../engine/formats.js';
import { HSL_BANDS } from '../engine/project.js';

const MASKS = { linear: 1, mirror: 2, circle: 3, rect: 4, heart: 5, star: 6 };
const hexRGB = (h) => { const s = String(h || '#000').replace('#', ''); const n = s.length === 3 ? s.split('').map((x) => x + x).join('') : s.padEnd(6, '0'); return [parseInt(n.slice(0, 2), 16) / 255, parseInt(n.slice(2, 4), 16) / 255, parseInt(n.slice(4, 6), 16) / 255]; };

export class Compositor {
    constructor(canvas, opts = {}) {
        this.canvas = canvas;
        const gl = createGL(canvas, opts);
        if (!gl) throw new Error('WebGL2 is not available in this browser.');
        this.gl = gl;
        this.layerP = new Program(gl, VERT, LAYER_FRAG, 'layer');
        this.blendP = new Program(gl, VERT, BLEND_FRAG, 'blend');
        this.transP = new Program(gl, VERT, TRANSITION_FRAG, 'transition');
        this.postP = new Program(gl, VERT, POST_FRAG, 'post');
        this.bgP = new Program(gl, VERT, BG_FRAG, 'background');
        this.outP = new Program(gl, VERT, OUT_FRAG, 'output');
        this.W = 0; this.H = 0;
        this.tex = new Map();      // key -> {t, stamp, frame}
        this.rasters = new Map();  // raster key -> {canvas, w, h, frame}
        this.curveTex = new Map();
        this.lutTex = new Map();
        this.frameNo = 0;
        this.empty = makeTexture(gl);
        gl.bindTexture(gl.TEXTURE_2D, this.empty);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
        this.emptyLut = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_3D, this.emptyLut);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, 1, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        this.boxes = [];
        this.lost = false;
        canvas.addEventListener?.('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; });
    }

    setSize(W, H) {
        if (W === this.W && H === this.H) return;
        this.W = W; this.H = H;
        this.canvas.width = W; this.canvas.height = H;
        const gl = this.gl;
        const names = ['accA', 'accB', 'layerT', 'trA', 'trB', 'tA', 'tB', 'tC'];
        for (const n of names) { if (this[n]) this[n].resize(W, H); else this[n] = new Target(gl, W, H); }
        this.rasters.clear();
    }

    /* ---------- textures ---------- */

    upload(key, image, stamp) {
        const gl = this.gl;
        let e = this.tex.get(key);
        if (!e) { e = { t: makeTexture(gl), stamp: null }; this.tex.set(key, e); }
        e.frame = this.frameNo;
        if (e.stamp !== stamp) {
            gl.bindTexture(gl.TEXTURE_2D, e.t);
            try {
                gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
                e.stamp = stamp;
            } catch (err) { console.warn('texture upload failed', key, err); return null; }
        }
        return e.t;
    }

    uploadMask(key, m) {
        const gl = this.gl;
        let e = this.tex.get(key);
        if (!e) { e = { t: makeTexture(gl), stamp: null }; this.tex.set(key, e); }
        e.frame = this.frameNo;
        if (e.stamp !== m.stamp) {
            gl.bindTexture(gl.TEXTURE_2D, e.t);
            gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, m.w, m.h, 0, gl.RED, gl.UNSIGNED_BYTE, m.data);
            gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
            e.stamp = m.stamp;
        }
        return e.t;
    }

    curves(curves) {
        const key = JSON.stringify(curves);
        let t = this.curveTex.get(key);
        if (t) return t;
        const gl = this.gl;
        const [m, r, g, b] = [curves.rgb, curves.r, curves.g, curves.b].map((pts) => curveLUT(pts));
        const data = new Uint8Array(256 * 4);
        for (let i = 0; i < 256; i++) { data[4 * i] = r[i] * 255; data[4 * i + 1] = g[i] * 255; data[4 * i + 2] = b[i] * 255; data[4 * i + 3] = m[i] * 255; }
        t = makeTexture(gl);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        if (this.curveTex.size > 64) { for (const v of this.curveTex.values()) gl.deleteTexture(v); this.curveTex.clear(); }
        this.curveTex.set(key, t);
        return t;
    }

    lut(id, cube) {
        let e = this.lutTex.get(id);
        if (e) return e;
        const gl = this.gl;
        const t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_3D, t);
        gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, w, gl.CLAMP_TO_EDGE);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, cube.size, cube.size, cube.size, 0, gl.RGBA, gl.UNSIGNED_BYTE, cubeToRGBA8(cube));
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        e = { t, size: cube.size };
        this.lutTex.set(id, e);
        return e;
    }

    raster(spec) {
        // a title filled with an image is drawn again once the image has loaded
        const mid = rasterMedia(spec);
        const image = (id) => (this.src && this.src.image ? this.src.image(id) : null);
        const key = rasterKey(spec, this.W, this.H, mid ? (image(mid) ? 'img' : 'noimg') : '');
        let r = this.rasters.get(key);
        if (!r) {
            r = rasterize(spec, this.W, this.H, { image });
            if (!r) return null;
            r.key = key;
            this.rasters.set(key, r);
        }
        r.frame = this.frameNo;
        return r;
    }

    gc() {
        const gl = this.gl;
        for (const [k, e] of this.tex) if (this.frameNo - e.frame > 240) { gl.deleteTexture(e.t); this.tex.delete(k); }
        for (const [k, r] of this.rasters) if (this.frameNo - r.frame > 90) this.rasters.delete(k);
    }

    /* ---------- passes ---------- */

    post(mode, from, to, P = [0, 0, 0, 0], Q = [0, 0, 0, 0], from2 = null) {
        to.bind(true);
        const p = this.postP.use();
        p.f('uCanvas', this.W, this.H).f('uTime', this.T).i('uMode', mode).f('uP', ...P).f('uQ', ...Q);
        p.tex('uTex', 0, from.tex);
        p.tex('uTex2', 1, from2 ? from2.tex : this.empty);
        p.draw();
    }

    blurInto(from, to, sigma) {
        this.post(POST_CODE.blurH, from, this.tC, [sigma, 0, 0, 0]);
        this.post(POST_CODE.blurV, this.tC, to, [sigma, 0, 0, 0]);
    }

    /** Multi-pass effects on a layer target, in place. */
    postChain(L, target) {
        const u = Math.min(this.W, this.H) / 1080;
        const list = L.effects.filter((e) => e.pass === 'multi');
        if (L.animBlur > 0.01) list.push({ id: 'blur', v: [L.animBlur * 0.75] });
        if (L.grade && L.grade.sharpness > 0.01) list.push({ id: 'sharpen', v: [L.grade.sharpness] });
        for (const e of list) {
            const v = e.v;
            switch (e.id) {
                case 'blur': this.blurInto(target, this.tA, Math.max(0.5, v[0] * 40 * u)); this.post(POST_CODE.copy, this.tA, target); break;
                case 'zoomBlur': this.post(POST_CODE.zoomBlur, target, this.tA, [v[0], v[1], v[2], 0]); this.post(POST_CODE.copy, this.tA, target); break;
                case 'radialBlur': this.post(POST_CODE.radialBlur, target, this.tA, [v[0], v[1], v[2], 0]); this.post(POST_CODE.copy, this.tA, target); break;
                case 'tiltShift': this.blurInto(target, this.tB, Math.max(0.5, v[0] * 24 * u)); this.post(POST_CODE.combineTilt, target, this.tA, [v[0], v[1], v[2], 0], [0, 0, 0, 0], this.tB); this.post(POST_CODE.copy, this.tA, target); break;
                case 'regionBlur': {
                    const pix = v[5] > 0.5;
                    if (!pix) this.blurInto(target, this.tB, Math.max(0.5, v[0] * 30 * u));
                    this.post(POST_CODE.combineRegion, target, this.tA, [v[1], v[2], v[3], v[4]], [pix ? 1 : 0, 0, 0, 0], pix ? null : this.tB);
                    this.post(POST_CODE.copy, this.tA, target);
                    break;
                }
                case 'glow': this.post(POST_CODE.threshold, target, this.tA, [v[1], 0, 0, 0]); this.blurInto(this.tA, this.tB, 22 * u); this.post(POST_CODE.combineGlow, target, this.tA, [v[0], 0, 0, 0], [0, 0, 0, 0], this.tB); this.post(POST_CODE.copy, this.tA, target); break;
                case 'sharpen': this.blurInto(target, this.tB, 1.6 * Math.max(1, u)); this.post(POST_CODE.combineSharpen, target, this.tA, [v[0], 0, 0, 0], [0, 0, 0, 0], this.tB); this.post(POST_CODE.copy, this.tA, target); break;
                case 'denoise': this.post(POST_CODE.denoise, target, this.tA, [v[0], 0, 0, 0]); this.post(POST_CODE.copy, this.tA, target); break;
            }
        }
    }

    setGrade(p, g) {
        if (!g || !g.active) { p.i('uGradeOn', 0); return; }
        p.i('uGradeOn', 1);
        p.f('uG1', g.exposure, g.contrast, g.highlights, g.shadows);
        p.f('uG2', g.whites, g.blacks, g.saturation, g.vibrance);
        p.f('uG3', g.temperature, g.tint, g.vignette, g.grain);
        const curvesOn = Object.values(g.curves).some((pts) => pts.length !== 2 || pts[0][0] !== 0 || pts[0][1] !== 0 || pts[1][0] !== 1 || pts[1][1] !== 1);
        let lutI = 0;
        if (g.lut && g.lut.id && this.src && this.src.lut) {
            const cube = this.src.lut(g.lut.id);
            if (cube) { const e = this.lut(g.lut.id, cube); p.tex('uLut', 3, e.t, this.gl.TEXTURE_3D); p.f('uLutSize', e.size); lutI = g.lut.intensity ?? 1; }
        }
        if (!lutI) { p.tex('uLut', 3, this.emptyLut, this.gl.TEXTURE_3D); p.f('uLutSize', 1); }
        p.f('uG4', g.fade, g.skinProtect ? 1 : 0, lutI, curvesOn ? 1 : 0);
        p.tex('uCurves', 2, curvesOn ? this.curves(g.curves) : this.empty);
        p.f('uLift', ...g.wheels.lift).f('uGammaW', ...g.wheels.gamma).f('uGain', ...g.wheels.gain).f('uOffset', ...g.wheels.offset);
        const hsl = new Float32Array(24);
        HSL_BANDS.forEach((_, i) => { const b = g.hsl[i] || { h: 0, s: 0, l: 0 }; hsl[3 * i] = b.h; hsl[3 * i + 1] = b.s; hsl[3 * i + 2] = b.l; });
        p.v3('uHsl', hsl);
    }

    setEffects(p, effects) {
        const uv = effects.filter((e) => e.pass === 'uv').slice(0, 4);
        const col = effects.filter((e) => e.pass === 'color').slice(0, 6);
        const pack = (list, n) => {
            const ids = new Int32Array(n), P = new Float32Array(4 * n), Q = new Float32Array(4 * n);
            list.forEach((e, i) => {
                ids[i] = FX_CODE[e.id] || 0;
                P.set(e.v.slice(0, 4), 4 * i);
                Q.set([e.v[4] || 0, e.v[5] || 0, e.v[6] || 0, e.dyn || 0], 4 * i);
            });
            return { ids, P, Q };
        };
        const a = pack(uv, 4), b = pack(col, 6);
        p.iv('uUvFx', a.ids).v4('uUvP', a.P).v4('uUvQ', a.Q);
        p.iv('uColFx', b.ids).v4('uColP', b.P).v4('uColQ', b.Q);
    }

    /** Draw a layer into `target`. Returns false if its source is not ready. */
    drawLayer(L, target, { record = true } = {}) {
        const gl = this.gl, W = this.W, H = this.H;
        const src = this.src;
        let tex = null, kind = 0, srcW = W, srcH = H, rot = 0, mirror = 0, size = null, solid = [0, 0, 0, 1], tex2 = null, mixB = 0;
        const t = L.transform;
        if (L.source && L.source.kind === 'color') {
            kind = 1; solid = [...hexRGB(L.source.color), 1];
        } else if (L.source) {
            const f = src && src.frame(L);
            if (!f || !f.image) return false;
            tex = this.upload(f.key, f.image, f.stamp);
            if (!tex) return false;
            rot = ((f.rot || 0) / 90) & 3; mirror = f.mirror ? 1 : 0;
            srcW = rot % 2 ? f.h : f.w; srcH = rot % 2 ? f.w : f.h;
            // frame blending: the second source frame, when the provider has it (D45)
            const bl = L.source.blend;
            if (bl && bl.w > 0 && f.blendA) {
                const g = src.frame(L, true);
                if (g && g.image) { tex2 = this.upload(g.key, g.image, g.stamp); if (tex2) mixB = bl.w; }
            }
        } else if (L.raster) {
            const r = this.raster(L.raster);
            if (!r) return false;
            tex = this.upload('r:' + L.clipId, r.canvas, r.key);
            srcW = r.w; srcH = r.h;
            size = [r.w, r.h];
        } else return false;
        if (!size) size = t.fit === 'none' && L.size ? L.size : fitSize(srcW, srcH, t.crop, t.fit, W, H, t.cell);
        const Hm = layerH(t, size, W, H);
        const inv = mat3inv(Hm);
        if (!inv) return false;
        if (record) this.boxes.push({ clipId: L.clipId, H: Hm, kind: L.kind });
        target.bind(true);
        const p = this.layerP.use();
        p.f('uCanvas', W, H).f('uTime', this.T);
        p.tex('uSrc', 0, tex || this.empty);
        p.tex('uSrc2', 4, tex2 || this.empty).f('uSrcMix', mixB);
        p.i('uSrcKind', kind).f('uSolid', ...solid).i('uSrcRot', rot).f('uSrcMirror', mirror).f('uSrcFlip', L._fbSource ? 1 : 0);
        p.m3('uInv', inv);
        const c = t.crop || { l: 0, t: 0, r: 0, b: 0 };
        p.f('uCrop', c.l, c.t, c.r, c.b).f('uFlip', t.flipH ? 1 : 0, t.flipV ? 1 : 0);
        if (t.cell) p.f('uCell', t.cell.x * W, t.cell.y * H, (t.cell.x + t.cell.w) * W, (t.cell.y + t.cell.h) * H).f('uCellRound', t.cell.round || 0);
        else p.f('uCell', -1e7, -1e7, 1e7, 1e7).f('uCellRound', 0);
        p.f('uLens', t.lens || 0).f('uOpacity', L.opacity).f('uSize', size[0] * (t.scale || 1), size[1] * (t.scale || 1)).f('uSrcPx', srcW, srcH);
        const st = L.stab;
        p.f('uStab', st ? st.shift[0] : 0, st ? st.shift[1] : 0, st ? st.zoom : 1);
        p.f('uWipe', L.wipe ?? 1);
        this.setGrade(p, L.grade);
        const k = L.key;
        if (k && k.type === 'chroma') { p.i('uKeyType', 1).f('uKeyColor', ...hexRGB(k.color)).f('uKeyP', k.similarity, k.smoothness, k.spill, k.invert ? 1 : 0); }
        else if (k && k.type === 'luma') { p.i('uKeyType', 2).f('uLuma', k.low, k.high, k.invert ? 1 : 0); }
        else p.i('uKeyType', 0);
        const m = L.mask;
        if (m && MASKS[m.type]) p.i('uMaskType', MASKS[m.type]).f('uMaskA', m.x, m.y, m.w, m.h).f('uMaskB', (m.rotation || 0) * Math.PI / 180, m.feather || 0, m.invert ? 1 : 0, m.round || 0);
        else p.i('uMaskType', 0);
        let segOn = 0;
        if (L.segment && src && src.seg) {
            const s = src.seg(L);
            if (s) { p.tex('uSeg', 1, this.uploadMask('s:' + L.clipId, s)); segOn = 1; p.f('uSegP', L.segment.threshold ?? 0.5, L.segment.invert ? 1 : 0); }
        }
        if (!segOn) p.tex('uSeg', 1, this.empty);
        p.i('uSegOn', segOn);
        this.setEffects(p, L.effects || []);
        p.draw();
        this.postChain(L, target);
        return true;
    }

    blend(dst, layer, mode, amount, out) {
        out.bind(true);
        const p = this.blendP.use();
        p.f('uCanvas', this.W, this.H).f('uTime', this.T);
        p.tex('uDst', 0, dst.tex).tex('uLayer', 1, layer.tex);
        p.i('uMode', BM_CODE[mode] ?? 0).f('uAmount', amount);
        p.draw();
    }

    background(plan, target) {
        const bg = plan.background || { type: 'color', color: '#000000' };
        const u = Math.min(this.W, this.H) / 1080;
        if (bg.type === 'blur' && bg.layer && this.drawLayer(bg.layer, this.layerT, { record: false })) {
            this.blurInto(this.layerT, this.tA, Math.max(4, (bg.blur ?? 0.6) * 90 * u));
            this.post(POST_CODE.darken, this.tA, target, [0.72, 0, 0, 0]);
            return;
        }
        if (bg.type === 'image' && bg.mediaId) {
            const L = { clipId: '__bg', kind: 'image', source: { kind: 'image', mediaId: bg.mediaId, time: 0 }, transform: { x: 0, y: 0, scale: 1, rotation: 0, crop: { l: 0, t: 0, r: 0, b: 0 }, fit: 'cover', cell: null }, opacity: 1, effects: [], grade: null };
            if (this.drawLayer(L, this.layerT, { record: false })) { this.post(POST_CODE.copy, this.layerT, target); return; }
        }
        target.bind(true);
        const p = this.bgP.use();
        p.f('uCanvas', this.W, this.H).f('uTime', this.T);
        const mode = bg.type === 'none' ? 0 : bg.type === 'gradient' ? 2 : 1;
        p.i('uMode', mode).f('uC1', ...hexRGB(bg.type === 'blur' ? '#000000' : bg.color)).f('uC2', ...hexRGB(bg.color2 || bg.color)).f('uAngle', bg.angle ?? 160);
        p.draw();
    }

    /**
     * @param plan  from planFrame
     * @param src   { frame(L), seg?(L), lut?(id) }
     */
    render(plan, src, { checker = false, toScreen = true } = {}) {
        if (this.lost) return null;
        this.setSize(plan.W, plan.H);
        this.src = src;
        this.T = plan.T;
        this.frameNo++;
        this.boxes = [];
        const acc = [this.accA, this.accB];
        let cur = 0;
        this.background(plan, acc[0]);
        for (const op of plan.ops) {
            if (op.op === 'layer') {
                if (this.drawLayer(op.layer, this.layerT)) { this.blend(acc[cur], this.layerT, op.layer.blend, 1, acc[1 - cur]); cur = 1 - cur; }
            } else if (op.op === 'transition') {
                if (!(op.a && this.drawLayer(op.a, this.trA))) this.trA.bind(true);
                if (!this.drawLayer(op.b, this.trB)) this.trB.bind(true);
                this.layerT.bind(true);
                const p = this.transP.use();
                p.f('uCanvas', this.W, this.H).f('uTime', this.T).tex('uA', 0, this.trA.tex).tex('uB', 1, this.trB.tex);
                p.i('uType', TR_CODE[op.type] || 1).f('uP', op.progress).f('uDir', op.dir[0], op.dir[1]);
                p.draw();
                this.blend(acc[cur], this.layerT, 'normal', 1, acc[1 - cur]);
                cur = 1 - cur;
            } else if (op.op === 'adjust') {
                const L = {
                    clipId: op.clipId, kind: 'adjust', _fbSource: true, source: null, raster: null,
                    transform: { x: 0, y: 0, scale: 1, rotation: 0, crop: { l: 0, t: 0, r: 0, b: 0 }, fit: 'none', cell: null },
                    size: [this.W, this.H], opacity: 1, grade: op.grade, effects: op.effects, wipe: 1
                };
                // the accumulator is the source: bind it through a synthetic frame provider
                const prev = this.src;
                this.src = { ...prev, frame: () => null };
                const ok = this.drawAdjust(L, acc[cur]);
                this.src = prev;
                if (ok) { this.blend(acc[cur], this.layerT, 'normal', op.opacity, acc[1 - cur]); cur = 1 - cur; }
            }
        }
        this.result = acc[cur];
        if (toScreen) this.present(checker);
        if (this.frameNo % 30 === 0) this.gc();
        return this.result;
    }

    drawAdjust(L, accT) {
        const gl = this.gl, W = this.W, H = this.H;
        this.layerT.bind(true);
        const p = this.layerP.use();
        p.f('uCanvas', W, H).f('uTime', this.T);
        p.tex('uSrc', 0, accT.tex);
        p.tex('uSrc2', 4, this.empty).f('uSrcMix', 0);
        p.i('uSrcKind', 0).f('uSolid', 0, 0, 0, 1).i('uSrcRot', 0).f('uSrcMirror', 0).f('uSrcFlip', 1);
        p.m3('uInv', [1 / W, 0, 0, 0, 1 / H, 0, 0, 0, 1]);
        p.f('uCrop', 0, 0, 0, 0).f('uFlip', 0, 0).f('uCell', -1e7, -1e7, 1e7, 1e7).f('uCellRound', 0);
        p.f('uLens', 0).f('uOpacity', 1).f('uSize', W, H).f('uSrcPx', W, H).f('uStab', 0, 0, 1).f('uWipe', 1);
        this.setGrade(p, L.grade);
        p.i('uKeyType', 0).i('uMaskType', 0).i('uSegOn', 0).tex('uSeg', 1, this.empty);
        this.setEffects(p, L.effects || []);
        p.draw();
        this.postChain(L, this.layerT);
        return true;
    }

    present(checker = false) {
        const gl = this.gl;
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, this.W, this.H);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        const p = this.outP.use();
        p.f('uCanvas', this.W, this.H).f('uTime', this.T).tex('uTex', 0, this.result.tex).i('uChecker', checker ? 1 : 0);
        p.draw();
    }

    /** RGBA of the last frame, top row first (premultiplied -> straight). */
    readPixels(straight = true) {
        const gl = this.gl, W = this.W, H = this.H;
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.result.fb);
        const buf = new Uint8Array(W * H * 4);
        gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, buf);
        const out = new Uint8ClampedArray(W * H * 4);
        const row = W * 4;
        for (let y = 0; y < H; y++) out.set(buf.subarray((H - 1 - y) * row, (H - y) * row), y * row);
        if (straight) for (let i = 0; i < out.length; i += 4) { const a = out[i + 3]; if (a && a < 255) { out[i] = Math.min(255, (out[i] * 255) / a); out[i + 1] = Math.min(255, (out[i + 1] * 255) / a); out[i + 2] = Math.min(255, (out[i + 2] * 255) / a); } }
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        return out;
    }

    dispose() {
        const gl = this.gl;
        for (const e of this.tex.values()) gl.deleteTexture(e.t);
        this.tex.clear();
        for (const n of ['accA', 'accB', 'layerT', 'trA', 'trB', 'tA', 'tB', 'tC']) if (this[n]) this[n].dispose();
        const ext = gl.getExtension('WEBGL_lose_context');
        if (ext) ext.loseContext();
    }
}
