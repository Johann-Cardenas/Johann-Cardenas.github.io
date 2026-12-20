/* ============================================================
   Cutline — thin WebGL2 helpers: programs with readable errors,
   typed uniform setters with cached locations, render targets.
   ============================================================ */

export function createGL(canvas, { preserveDrawingBuffer = false, alpha = true } = {}) {
    const gl = canvas.getContext('webgl2', { alpha, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer, powerPreference: 'high-performance' });
    if (!gl) return null;
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.BROWSER_DEFAULT_WEBGL);
    return gl;
}

function compile(gl, type, src, name) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(sh) || '';
        const lines = src.split('\n');
        const m = /ERROR: \d+:(\d+)/.exec(log);
        const at = m ? +m[1] : 0;
        const ctx = at ? lines.slice(Math.max(0, at - 3), at + 2).map((l, i) => `${at - 2 + i}: ${l}`).join('\n') : '';
        throw new Error(`${name} shader: ${log}\n${ctx}`);
    }
    return sh;
}

export class Program {
    constructor(gl, vert, frag, name) {
        this.gl = gl;
        this.name = name;
        const p = gl.createProgram();
        gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vert, name + '.vert'));
        gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, frag, name + '.frag'));
        gl.bindAttribLocation(p, 0, 'aPos');
        gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`${name} link: ${gl.getProgramInfoLog(p)}`);
        this.p = p;
        this.loc = new Map();
        // Every sampler starts on unit 0. A sampler3D left there beside a
        // sampler2D makes every draw fail ("two textures of different types
        // use the same sampler location"), even when the shader never reads
        // it. Park non-2D samplers on the last units; tex() rebinds as used.
        gl.useProgram(p);
        let spare = gl.getParameter(gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS) - 1;
        for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) {
            const u = gl.getActiveUniform(p, i);
            if (u && (u.type === gl.SAMPLER_3D || u.type === gl.SAMPLER_CUBE || u.type === gl.SAMPLER_2D_ARRAY)) gl.uniform1i(gl.getUniformLocation(p, u.name), spare--);
        }
        gl.useProgram(null);
        this.vao = gl.createVertexArray();
        gl.bindVertexArray(this.vao);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        gl.bindVertexArray(null);
    }
    use() { this.gl.useProgram(this.p); this.gl.bindVertexArray(this.vao); return this; }
    l(name) {
        let v = this.loc.get(name);
        if (v === undefined) { v = this.gl.getUniformLocation(this.p, name); this.loc.set(name, v); }
        return v;
    }
    f(name, ...v) {
        const L = this.l(name); if (L === null) return this;
        const gl = this.gl;
        if (v.length === 1) gl.uniform1f(L, v[0]); else if (v.length === 2) gl.uniform2f(L, v[0], v[1]);
        else if (v.length === 3) gl.uniform3f(L, v[0], v[1], v[2]); else gl.uniform4f(L, v[0], v[1], v[2], v[3]);
        return this;
    }
    i(name, v) { const L = this.l(name); if (L !== null) this.gl.uniform1i(L, v); return this; }
    iv(name, arr) { const L = this.l(name); if (L !== null) this.gl.uniform1iv(L, arr); return this; }
    v3(name, arr) { const L = this.l(name); if (L !== null) this.gl.uniform3fv(L, arr); return this; }
    v4(name, arr) { const L = this.l(name); if (L !== null) this.gl.uniform4fv(L, arr); return this; }
    /** row-major 3x3 -> GLSL column-major */
    m3(name, m) {
        const L = this.l(name); if (L === null) return this;
        this.gl.uniformMatrix3fv(L, false, [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]);
        return this;
    }
    tex(name, unit, texture, target) {
        const gl = this.gl;
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(target || gl.TEXTURE_2D, texture);
        this.i(name, unit);
        return this;
    }
    draw() { this.gl.drawArrays(this.gl.TRIANGLES, 0, 3); }
}

export function makeTexture(gl, { filter = 'linear' } = {}) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    const f = filter === 'linear' ? gl.LINEAR : gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
}

export class Target {
    constructor(gl, w, h) {
        this.gl = gl;
        this.tex = makeTexture(gl);
        this.fb = gl.createFramebuffer();
        this.resize(w, h);
    }
    resize(w, h) {
        const gl = this.gl;
        this.w = w; this.h = h;
        gl.bindTexture(gl.TEXTURE_2D, this.tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.tex, 0);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    bind(clear = true) {
        const gl = this.gl;
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
        gl.viewport(0, 0, this.w, this.h);
        if (clear) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
    }
    dispose() { this.gl.deleteTexture(this.tex); this.gl.deleteFramebuffer(this.fb); }
}
