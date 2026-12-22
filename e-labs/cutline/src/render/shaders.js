/* ============================================================
   Cutline — GLSL ES 3.00 sources.

   Ids for effects, transitions and blend modes are generated from the
   catalogue as #defines, so adding a menu entry without a `case` here
   fails the test suite (test/render.test.mjs) instead of rendering
   nothing. Coordinates: vPos is canvas pixels, origin top-left, y down.
   Source textures are uploaded unflipped and premultiplied (row 0 = top);
   framebuffer textures are sampled through fb() which flips y.
   ============================================================ */

import { EFFECTS, TRANSITIONS, BLEND_MODES } from '../engine/catalog.js';

const FX_IDS = Object.keys(EFFECTS);
const TR_IDS = Object.keys(TRANSITIONS);

export const FX_CODE = Object.fromEntries(FX_IDS.map((id, i) => [id, i + 1]));
export const TR_CODE = Object.fromEntries(TR_IDS.map((id, i) => [id, i + 1]));
export const BM_CODE = Object.fromEntries(BLEND_MODES.map((id, i) => [id, i]));
export const POST_CODE = { blurH: 1, blurV: 2, zoomBlur: 3, radialBlur: 4, threshold: 5, combineTilt: 6, combineRegion: 7, combineGlow: 8, combineSharpen: 9, denoise: 10, copy: 11, darken: 12 };

const DEFINES = [
    ...FX_IDS.map((id) => `#define FX_${id} ${FX_CODE[id]}`),
    ...TR_IDS.map((id) => `#define TR_${id} ${TR_CODE[id]}`),
    ...BLEND_MODES.map((id) => `#define BM_${id} ${BM_CODE[id]}`),
    ...Object.entries(POST_CODE).map(([k, v]) => `#define PO_${k} ${v}`)
].join('\n');

export const VERT = `#version 300 es
in vec2 aPos;
uniform vec2 uCanvas;
out vec2 vPos;
void main() {
    vPos = vec2((aPos.x + 1.0) * 0.5 * uCanvas.x, (1.0 - aPos.y) * 0.5 * uCanvas.y);
    gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const COMMON = `
precision highp float;
precision highp int;
${DEFINES}
in vec2 vPos;
out vec4 o;
uniform vec2 uCanvas;
uniform float uTime;
vec2 fbuv(vec2 px) { return vec2(px.x / uCanvas.x, 1.0 - px.y / uCanvas.y); }
float hash11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash21(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1, 0)), u.x), mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p *= 2.03; a *= 0.5; } return s; }
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 hue2rgb(float h) { return clamp(abs(mod(h * 6.0 + vec3(0, 4, 2), 6.0) - 3.0) - 1.0, 0.0, 1.0); }
vec3 rgb2hsv(vec3 c) {
    vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
    vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
    vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
    float d = q.x - min(q.w, q.y);
    return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + 1e-10)), d / (q.x + 1e-10), q.x);
}
vec3 hsv2rgb(vec3 c) { return c.z * mix(vec3(1.0), hue2rgb(c.x), c.y); }
vec3 toLin(vec3 c) { return pow(max(c, 0.0), vec3(2.2)); }
vec3 toGam(vec3 c) { return pow(max(c, 0.0), vec3(1.0 / 2.2)); }
float sdHeart(vec2 p) {
    p.x = abs(p.x);
    if (p.y + p.x > 1.0) return sqrt(dot(p - vec2(0.25, 0.75), p - vec2(0.25, 0.75))) - sqrt(2.0) / 4.0;
    return sqrt(min(dot(p - vec2(0.0, 1.0), p - vec2(0.0, 1.0)), dot(p - 0.5 * max(p.x + p.y, 0.0), p - 0.5 * max(p.x + p.y, 0.0)))) * sign(p.x - p.y);
}
float sdStar5(vec2 p, float r, float rf) {
    const vec2 k1 = vec2(0.809016994375, -0.587785252292);
    const vec2 k2 = vec2(-k1.x, k1.y);
    p.x = abs(p.x);
    p -= 2.0 * max(dot(k1, p), 0.0) * k1;
    p -= 2.0 * max(dot(k2, p), 0.0) * k2;
    p.x = abs(p.x);
    p.y -= r;
    vec2 ba = rf * vec2(-k1.y, k1.x) - vec2(0, 1);
    float h = clamp(dot(p, ba) / dot(ba, ba), 0.0, r);
    return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y);
}
float sdRoundBox(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
`;

/* ---------------- the layer shader ---------------- */

export const LAYER_FRAG = `#version 300 es
${COMMON}
precision highp sampler3D;
uniform sampler2D uSrc;
uniform sampler2D uSrc2;
uniform float uSrcMix;
uniform sampler2D uSeg;
uniform sampler2D uCurves;
uniform sampler3D uLut;
uniform int uSrcKind;
uniform int uSrcRot;
uniform float uSrcMirror;
uniform float uSrcFlip;
uniform vec4 uSolid;
uniform mat3 uInv;
uniform vec4 uCrop;
uniform vec2 uFlip;
uniform vec4 uCell;
uniform float uCellRound;
uniform float uLens;
uniform float uOpacity;
uniform vec2 uSize;
uniform vec2 uSrcPx;
uniform vec3 uStab;
uniform float uWipe;
uniform int uGradeOn;
uniform vec4 uG1;
uniform vec4 uG2;
uniform vec4 uG3;
uniform vec4 uG4;
uniform vec3 uLift;
uniform vec3 uGammaW;
uniform vec3 uGain;
uniform vec3 uOffset;
uniform vec3 uHsl[8];
uniform float uLutSize;
uniform int uKeyType;
uniform vec3 uKeyColor;
uniform vec4 uKeyP;
uniform vec3 uLuma;
uniform int uMaskType;
uniform vec4 uMaskA;
uniform vec4 uMaskB;
uniform int uSegOn;
uniform vec2 uSegP;
uniform int uUvFx[4];
uniform vec4 uUvP[4];
uniform vec4 uUvQ[4];
uniform int uColFx[6];
uniform vec4 uColP[6];
uniform vec4 uColQ[6];

vec2 aspectC(vec2 d) { return d * vec2(uSize.x / max(uSize.y, 1.0), 1.0); }

vec2 uvEffect(int id, vec2 uv, vec4 P, vec4 Q, inout vec2 ca) {
    float t = uTime;
    switch (id) {
        case FX_vhs: {
            float a = P.x;
            float line = floor(uv.y * 240.0);
            uv.x += (hash11(line + floor(t * 24.0) * 7.0) - 0.5) * 0.006 * a + sin(uv.y * 40.0 + t * 6.0) * 0.0025 * a;
            float band = smoothstep(0.03, 0.0, abs(fract(uv.y * 0.5 - t * 0.07) - 0.5) - 0.45);
            uv.x += band * 0.02 * a * (hash11(floor(t * 30.0)) - 0.5);
            ca += vec2(0.004 * a, 0.0);
            return uv;
        }
        case FX_rgbSplit: { float ang = P.y * 6.2831853; ca += vec2(cos(ang), sin(ang)) * P.x * 0.025; return uv; }
        case FX_glitch: {
            float a = P.x, sp = 4.0 + P.y * 20.0;
            float k = floor(t * sp);
            vec2 blk = floor(uv * vec2(6.0, 22.0));
            float r = hash21(blk.yy + k);
            if (r < a * 0.35) uv.x += (hash21(blk + k * 1.7) - 0.5) * 0.25 * a;
            if (hash11(k * 3.1) < a * 0.5) ca += vec2(0.012 * a, 0.0);
            return uv;
        }
        case FX_pixelate: {
            float n = mix(260.0, 10.0, pow(P.x, 0.6));
            vec2 cells = vec2(n * uSize.x / max(uSize.x, uSize.y), n * uSize.y / max(uSize.x, uSize.y));
            return (floor(uv * cells) + 0.5) / cells;
        }
        case FX_wave: { uv.x += sin(uv.y * (4.0 + 40.0 * P.y) + t * (1.0 + 10.0 * P.z)) * 0.035 * P.x; uv.y += cos(uv.x * (3.0 + 20.0 * P.y) + t * (1.0 + 8.0 * P.z)) * 0.01 * P.x; return uv; }
        case FX_fisheye: {
            vec2 d = aspectC(uv - 0.5);
            float r = length(d);
            float k = P.x * 1.6;
            float f = (1.0 + k * r * r) / (1.0 + k * 0.25);
            return 0.5 + (uv - 0.5) * f;
        }
        case FX_kaleidoscope: {
            float n = 3.0 + floor(P.x * 9.0);
            vec2 d = aspectC(uv - 0.5);
            float r = length(d), a = atan(d.y, d.x) + t * P.y * 1.5;
            float seg = 6.2831853 / n;
            a = mod(a, seg); a = abs(a - seg * 0.5);
            d = vec2(cos(a), sin(a)) * r;
            return 0.5 + d / vec2(uSize.x / max(uSize.y, 1.0), 1.0);
        }
        case FX_mirror: {
            int m = int(P.x + 0.5);
            if (m == 0 && uv.x > 0.5) uv.x = 1.0 - uv.x;
            if (m == 1 && uv.x < 0.5) uv.x = 1.0 - uv.x;
            if (m == 2 && uv.y > 0.5) uv.y = 1.0 - uv.y;
            if (m == 3) { if (uv.x > 0.5) uv.x = 1.0 - uv.x; if (uv.y > 0.5) uv.y = 1.0 - uv.y; }
            return uv;
        }
        case FX_swirl: {
            vec2 asp = vec2(uSize.x / max(uSize.y, 1.0), 1.0);
            vec2 d = (uv - 0.5) * asp;
            float r = length(d), R = 0.05 + P.y * 0.6;
            if (r < R) { float a = P.x * 6.0 * pow(1.0 - r / R, 2.0); float s = sin(a), c = cos(a); d = mat2(c, -s, s, c) * d; }
            return 0.5 + d / asp;
        }
    }
    return uv;
}

/* display-orientation uv -> stored-texture uv (clockwise quarter turns,
   mirror applied inside the rotated frame, as in Stride Lab's orienter) */
vec2 orient(vec2 d) {
    vec2 s = d;
    if (uSrcRot == 1) s = vec2(d.y, 1.0 - d.x);
    else if (uSrcRot == 2) s = vec2(1.0 - d.x, 1.0 - d.y);
    else if (uSrcRot == 3) s = vec2(1.0 - d.y, d.x);
    if (uSrcMirror > 0.5) s.x = 1.0 - s.x;
    if (uSrcFlip > 0.5) s.y = 1.0 - s.y;
    return s;
}
/* frame blending (slow motion): the next source frame mixed in by uSrcMix; both frames come from the same
   file, so they share orientation and size */
vec4 srcTex(vec2 s) {
    vec4 a = texture(uSrc, s);
    return uSrcMix > 0.0 ? mix(a, texture(uSrc2, s), uSrcMix) : a;
}
vec4 sampleSrc(vec2 suv, vec2 ca) {
    if (uSrcKind == 1) return uSolid;
    if (ca == vec2(0.0)) return srcTex(orient(suv));
    vec4 c = srcTex(orient(suv));
    float r = srcTex(orient(suv + ca)).r, b = srcTex(orient(suv - ca)).b;
    return vec4(r, c.g, b, c.a);
}

vec3 colorEffect(int id, vec3 c, inout float a, vec2 uv, vec2 suv, vec4 P, vec4 Q) {
    float t = uTime;
    switch (id) {
        case FX_vhs: {
            float k = P.x;
            c = mix(c, vec3(luma(c)), 0.25 * k);
            c += (hash21(vPos * 0.5 + t * 61.0) - 0.5) * 0.12 * k;
            c *= 1.0 - 0.12 * k * (0.5 + 0.5 * sin(vPos.y * 1.6));
            c.r += 0.04 * k; c.b -= 0.02 * k;
            return c;
        }
        case FX_lightLeak: {
            float k = P.x;
            vec2 p = uv * vec2(1.6, 1.0);
            float n = fbm(p * 1.4 + vec2(t * (0.1 + P.z * 0.6), t * 0.05));
            float m = smoothstep(0.35, 0.95, n) * smoothstep(1.2, 0.0, uv.x + 0.3 * sin(t * 0.3));
            vec3 col = mix(hue2rgb(P.y), vec3(1.0, 0.85, 0.6), 0.35);
            return c + col * m * k * 0.9;
        }
        case FX_flare: {
            vec2 asp = vec2(uSize.x / max(uSize.y, 1.0), 1.0);
            vec2 L = vec2(P.y, P.z);
            vec2 d = (uv - L) * asp;
            float r = length(d);
            float glare = exp(-r * 9.0) * 1.2 + exp(-r * 2.5) * 0.25;
            float ang = atan(d.y, d.x);
            float rays = pow(abs(sin(ang * 6.0 + t * 0.2)), 40.0) * exp(-r * 4.0) * 0.5;
            vec3 col = vec3(1.0, 0.9, 0.75) * (glare + rays);
            for (int i = 1; i <= 3; i++) {
                vec2 g = L + (vec2(0.5) - L) * (0.5 * float(i));
                float rg = length((uv - g) * asp);
                col += vec3(0.4, 0.7, 1.0) * smoothstep(0.06 / float(i), 0.0, abs(rg - 0.05 * float(i))) * 0.15;
            }
            return c + col * P.x;
        }
        case FX_sparkles: {
            vec2 g = vPos / (18.0 + P.y * 50.0);
            vec2 cid = floor(g), f = fract(g) - 0.5;
            float h = hash21(cid);
            float on = step(0.92, h);
            float tw = 0.5 + 0.5 * sin(t * (3.0 + h * 6.0) + h * 50.0);
            float s = max(0.0, 1.0 - length(f) * 6.0) + max(0.0, 1.0 - abs(f.x) * 30.0) * max(0.0, 1.0 - abs(f.y) * 3.0) * 0.6 + max(0.0, 1.0 - abs(f.y) * 30.0) * max(0.0, 1.0 - abs(f.x) * 3.0) * 0.6;
            return c + vec3(1.0, 0.97, 0.85) * s * on * tw * P.x * 1.5;
        }
        case FX_snow: {
            vec3 acc = vec3(0.0);
            for (int i = 0; i < 3; i++) {
                float sc = 30.0 + float(i) * 25.0;
                vec2 p = vPos / uCanvas.y * sc;
                p.y -= t * (1.0 + P.y * 4.0) * (1.0 + float(i) * 0.5);
                p.x += sin(p.y * 0.4 + float(i)) * 0.3;
                vec2 cid = floor(p), f = fract(p) - 0.5;
                float h = hash21(cid + float(i) * 13.0);
                float d = length(f - (vec2(hash11(h * 91.0), hash11(h * 37.0)) - 0.5) * 0.6);
                acc += vec3(smoothstep(0.12, 0.02, d) * step(0.75, h));
            }
            return c + acc * P.x;
        }
        case FX_bokeh: {
            vec3 acc = vec3(0.0);
            for (int i = 0; i < 12; i++) {
                float fi = float(i);
                vec2 cpos = vec2(hash11(fi * 3.7), hash11(fi * 9.1)) + vec2(sin(t * 0.13 + fi), cos(t * 0.11 + fi * 1.3)) * 0.06;
                float rad = 0.04 + 0.08 * hash11(fi * 5.3);
                float d = length((uv - cpos) * vec2(uSize.x / max(uSize.y, 1.0), 1.0));
                acc += hue2rgb(P.y + 0.08 * hash11(fi)) * smoothstep(rad, rad * 0.85, d) * (0.4 + 0.6 * hash11(fi * 7.7));
            }
            return c + acc * 0.35 * P.x;
        }
        case FX_crt: {
            float k = P.x;
            float dens = 1.0 + P.y * 3.0;
            c *= 1.0 - k * 0.35 * (0.5 + 0.5 * sin(vPos.y * 3.14159 / dens));
            float m = mod(floor(vPos.x), 3.0);
            vec3 mask = m < 1.0 ? vec3(1.0, 0.7, 0.7) : m < 2.0 ? vec3(0.7, 1.0, 0.7) : vec3(0.7, 0.7, 1.0);
            c *= mix(vec3(1.0), mask, 0.5 * k);
            vec2 d = uv - 0.5;
            c *= 1.0 - k * 0.6 * dot(d, d);
            return c * (1.0 + 0.15 * k);
        }
        case FX_filmBurn: {
            float k = P.x;
            float n = fbm(uv * 3.0 + vec2(t * (0.2 + P.y), -t * 0.3));
            float edge = smoothstep(0.55, 0.9, n + 0.35 * length(uv - 0.5));
            vec3 burn = mix(vec3(1.0, 0.35, 0.05), vec3(1.0, 0.95, 0.8), smoothstep(0.75, 1.0, n));
            float flick = 0.8 + 0.2 * hash11(floor(t * 18.0));
            return mix(c, c + burn, edge * k * flick);
        }
        case FX_scratches: {
            float fr = floor(t * 24.0);
            float k = 0.0;
            for (int i = 0; i < 4; i++) {
                float h = hash11(fr * 1.3 + float(i) * 17.0);
                float x = hash11(fr * 0.7 + float(i) * 31.0);
                if (h < 0.6) k += smoothstep(0.0012, 0.0, abs(uv.x - x)) * (0.5 + 0.5 * vnoise(vec2(uv.y * 40.0, fr)));
            }
            return mix(c, vec3(0.92), clamp(k, 0.0, 1.0) * P.x);
        }
        case FX_dust: {
            float fr = floor(t * 12.0);
            vec2 g = vPos / 6.0;
            float h = hash21(floor(g) + fr * 13.1);
            float speck = step(0.9985, h);
            return mix(c, vec3(0.05), speck * P.x);
        }
        case FX_beatFlash: { float k = P.x * exp(-Q.w / max(0.03, P.y * 0.6)); return mix(c, vec3(1.0), clamp(k, 0.0, 1.0) * 0.85); }
        case FX_beatColor: {
            float k = P.x * exp(-Q.w / max(0.03, P.z * 0.6));
            return mix(c, c * (0.4 + 1.2 * hue2rgb(P.y)), clamp(k, 0.0, 1.0) * 0.7);
        }
        case FX_audioGlow: { float lv = Q.w; return c + c * lv * P.x * 0.8 + vec3(0.05) * lv * P.x; }
        case FX_posterize: { float n = 2.0 + floor((1.0 - P.x) * 10.0); return floor(c * n + 0.5) / n; }
        case FX_duotone: {
            float l = luma(c);
            vec3 d = mix(hue2rgb(P.y) * 0.35, mix(hue2rgb(P.z), vec3(1.0), 0.35), smoothstep(0.0, 1.0, l));
            return mix(c, d, P.x);
        }
        case FX_invert: return mix(c, 1.0 - c, P.x);
        case FX_edges: {
            vec2 px = 1.0 / max(uSrcPx, vec2(1.0));
            float tl = luma(texture(uSrc, suv + px * vec2(-1, -1)).rgb), tc = luma(texture(uSrc, suv + px * vec2(0, -1)).rgb), tr = luma(texture(uSrc, suv + px * vec2(1, -1)).rgb);
            float ml = luma(texture(uSrc, suv + px * vec2(-1, 0)).rgb), mr = luma(texture(uSrc, suv + px * vec2(1, 0)).rgb);
            float bl = luma(texture(uSrc, suv + px * vec2(-1, 1)).rgb), bc = luma(texture(uSrc, suv + px * vec2(0, 1)).rgb), br = luma(texture(uSrc, suv + px * vec2(1, 1)).rgb);
            float gx = -tl - 2.0 * ml - bl + tr + 2.0 * mr + br, gy = -tl - 2.0 * tc - tr + bl + 2.0 * bc + br;
            float e = clamp(length(vec2(gx, gy)) * 2.5, 0.0, 1.0);
            return mix(c, vec3(1.0 - e), P.x);
        }
        case FX_halftone: {
            float s = 4.0 + P.y * 18.0;
            vec2 rot = mat2(0.7071, -0.7071, 0.7071, 0.7071) * vPos;
            vec2 f = fract(rot / s) - 0.5;
            float l = luma(c);
            float r = sqrt(1.0 - l) * 0.62;
            float dotv = smoothstep(r, r - 0.08, length(f));
            return mix(c, vec3(1.0 - dotv) * mix(vec3(1.0), c / max(l, 0.05), 0.35), P.x);
        }
    }
    return c;
}

vec3 grade(vec3 c, vec2 luv) {
    // exposure and white balance in linear light
    vec3 lin = toLin(c);
    lin *= exp2(uG1.x * 2.0);
    float temp = uG3.x, tint = uG3.y;
    lin *= vec3(1.0 + 0.3 * temp + 0.08 * tint, 1.0 - 0.18 * tint, 1.0 - 0.3 * temp + 0.08 * tint);
    c = toGam(lin);
    // lift / gamma / gain / offset
    c = c * (1.0 + uGain) + uLift * (1.0 - c);
    c = pow(max(c, 0.0), 1.0 / max(1.0 + uGammaW, vec3(0.1)));
    c += uOffset;
    // tone: contrast around mid grey, then regional adjustments
    float l = luma(c);
    c = (c - 0.5) * (1.0 + uG1.y) + 0.5;
    l = luma(c);
    c += uG1.z * 0.35 * smoothstep(0.45, 1.0, l);
    c += uG1.w * 0.35 * (1.0 - smoothstep(0.0, 0.55, l));
    c += uG2.x * 0.25 * smoothstep(0.7, 1.0, l);
    c += uG2.y * 0.2 * (1.0 - smoothstep(0.0, 0.3, l));
    c = mix(c, 0.06 + c * 0.86, uG4.x);
    c = clamp(c, 0.0, 1.0);
    // curves (texture: rgb per channel, a = master)
    if (uG4.w > 0.5) {
        c = vec3(texture(uCurves, vec2(c.r * 255.0 / 256.0 + 0.5 / 256.0, 0.5)).a, texture(uCurves, vec2(c.g * 255.0 / 256.0 + 0.5 / 256.0, 0.5)).a, texture(uCurves, vec2(c.b * 255.0 / 256.0 + 0.5 / 256.0, 0.5)).a);
        c = vec3(texture(uCurves, vec2(c.r * 255.0 / 256.0 + 0.5 / 256.0, 0.5)).r, texture(uCurves, vec2(c.g * 255.0 / 256.0 + 0.5 / 256.0, 0.5)).g, texture(uCurves, vec2(c.b * 255.0 / 256.0 + 0.5 / 256.0, 0.5)).b);
    }
    // saturation / vibrance with skin protection
    vec3 hsv = rgb2hsv(c);
    float skin = uG4.y > 0.5 ? smoothstep(0.12, 0.02, abs(hsv.x - 0.07)) * smoothstep(0.1, 0.25, hsv.y) * smoothstep(0.75, 0.45, hsv.y) : 0.0;
    float sat = uG2.z, vib = uG2.w;
    if (sat > 0.0) sat *= 1.0 - 0.6 * skin;
    if (vib > 0.0) vib *= 1.0 - 0.8 * skin;
    l = luma(c);
    c = mix(vec3(l), c, 1.0 + sat);
    float vs = vib * (1.0 - hsv.y);
    c = mix(vec3(luma(c)), c, 1.0 + vs);
    // HSL mixer: 8 hue bands
    hsv = rgb2hsv(clamp(c, 0.0, 1.0));
    float centers[8] = float[8](0.0, 0.0833, 0.1667, 0.3333, 0.5, 0.6667, 0.75, 0.8333);
    float dh = 0.0, ds = 0.0, dl = 0.0, wsum = 0.0;
    for (int i = 0; i < 8; i++) {
        float d = abs(hsv.x - centers[i]); d = min(d, 1.0 - d);
        float w = smoothstep(0.1, 0.0, d) * smoothstep(0.0, 0.12, hsv.y);
        dh += uHsl[i].x * w; ds += uHsl[i].y * w; dl += uHsl[i].z * w; wsum += w;
    }
    if (wsum > 0.0) {
        float prot = 1.0 - 0.7 * skin;
        hsv.x = fract(hsv.x + dh * 0.0833 * prot);
        hsv.y = clamp(hsv.y * (1.0 + ds * prot), 0.0, 1.0);
        hsv.z = clamp(hsv.z * (1.0 + dl * 0.5 * prot), 0.0, 1.0);
        c = hsv2rgb(hsv);
    }
    // 3D LUT
    if (uG4.z > 0.0) {
        vec3 lc = clamp(c, 0.0, 1.0) * ((uLutSize - 1.0) / uLutSize) + 0.5 / uLutSize;
        c = mix(c, texture(uLut, lc).rgb, uG4.z);
    }
    // vignette and grain
    vec2 d = luv - 0.5;
    c *= 1.0 - uG3.z * smoothstep(0.25, 0.85, length(d * vec2(1.0, 1.15)) * 1.3);
    c += (hash21(vPos + fract(uTime * 13.7) * 311.0) - 0.5) * 0.16 * uG3.w;
    return clamp(c, 0.0, 1.0);
}

float keyAlpha(vec3 c) {
    if (uKeyType == 1) {
        float Y = luma(c);
        vec2 cc = vec2(c.b - Y, c.r - Y);
        float kY = luma(uKeyColor);
        vec2 kc = vec2(uKeyColor.b - kY, uKeyColor.r - kY);
        float d = length(cc - kc);
        float a = smoothstep(uKeyP.x * 0.5, uKeyP.x * 0.5 + uKeyP.y * 0.5 + 0.001, d);
        return uKeyP.w > 0.5 ? 1.0 - a : a;
    }
    if (uKeyType == 2) {
        float l = luma(c);
        float a = smoothstep(uLuma.x, max(uLuma.y, uLuma.x + 0.001), l);
        return uLuma.z > 0.5 ? 1.0 - a : a;
    }
    return 1.0;
}

vec3 despill(vec3 c, float a) {
    if (uKeyType != 1 || uKeyP.z <= 0.0) return c;
    vec3 k = normalize(uKeyColor + 1e-4);
    float amt = max(0.0, dot(c, k) - luma(c));
    return mix(c, c - k * amt + vec3(amt * 0.33), uKeyP.z * (1.0 - a * 0.5));
}

float maskAlpha(vec2 luv) {
    if (uMaskType == 0) return 1.0;
    vec2 asp = vec2(uSize.x / max(uSize.y, 1.0), 1.0);
    vec2 p = (luv - 0.5 - uMaskA.xy) * asp;
    float s = sin(-uMaskB.x), c = cos(-uMaskB.x);
    p = mat2(c, s, -s, c) * p;
    vec2 hs = max(uMaskA.zw * 0.5 * asp, vec2(1e-4));
    float feather = max(uMaskB.y, 0.0005);
    float d;
    if (uMaskType == 1) d = p.y;
    else if (uMaskType == 2) d = abs(p.y) - hs.y;
    else if (uMaskType == 3) d = (length(p / hs) - 1.0) * min(hs.x, hs.y);
    else if (uMaskType == 4) d = sdRoundBox(p, hs, uMaskB.w * min(hs.x, hs.y));
    else if (uMaskType == 5) d = sdHeart(vec2(p.x, -p.y) / hs.y * 0.9 + vec2(0.0, 0.55)) * hs.y;
    else d = sdStar5(p / hs.y, 0.95, 0.45) * hs.y;
    float a = 1.0 - smoothstep(-feather, feather, d);
    return uMaskB.z > 0.5 ? 1.0 - a : a;
}

void main() {
    vec2 px = vPos;
    if (px.x < uCell.x || px.y < uCell.y || px.x > uCell.z || px.y > uCell.w) { o = vec4(0.0); return; }
    float cellA = 1.0;
    if (uCellRound > 0.0) {
        vec2 cc = (uCell.xy + uCell.zw) * 0.5, hs = (uCell.zw - uCell.xy) * 0.5;
        float r = uCellRound * min(hs.x, hs.y);
        cellA = 1.0 - smoothstep(-1.0, 1.0, sdRoundBox(px - cc, hs, r));
    }
    vec3 q = uInv * vec3(px, 1.0);
    if (q.z <= 0.0) { o = vec4(0.0); return; }
    vec2 uv = q.xy / q.z;
    vec2 luv = uv;
    vec2 fw = max(fwidth(uv), vec2(1e-6));
    float edge = clamp(min(min(uv.x, 1.0 - uv.x) / fw.x, min(uv.y, 1.0 - uv.y) / fw.y) + 0.5, 0.0, 1.0);
    if (edge <= 0.0) { o = vec4(0.0); return; }
    vec2 ca = vec2(0.0);
    for (int i = 0; i < 4; i++) { if (uUvFx[i] == 0) break; uv = uvEffect(uUvFx[i], uv, uUvP[i], uUvQ[i], ca); }
    if (uLens != 0.0) { vec2 d = uv - 0.5; float r2 = dot(d * vec2(uSize.x / max(uSize.y, 1.0), 1.0), d * vec2(uSize.x / max(uSize.y, 1.0), 1.0)); uv = 0.5 + d * (1.0 + uLens * r2); }
    if (uFlip.x > 0.5) uv.x = 1.0 - uv.x;
    if (uFlip.y > 0.5) uv.y = 1.0 - uv.y;
    vec2 suv = vec2(uCrop.x + uv.x * (1.0 - uCrop.x - uCrop.z), uCrop.y + uv.y * (1.0 - uCrop.y - uCrop.w));
    suv = (suv - 0.5) / uStab.z + 0.5 - uStab.xy;
    float inside = step(0.0, suv.x) * step(suv.x, 1.0) * step(0.0, suv.y) * step(suv.y, 1.0);
    vec4 s = sampleSrc(clamp(suv, 0.0, 1.0), ca);
    s *= mix(1.0, inside, step(0.5, float(uSrcKind == 0 ? 1 : 0)));
    float a = s.a;
    vec3 c = a > 0.0 ? s.rgb / a : vec3(0.0);
    if (uGradeOn == 1) c = grade(c, luv);
    for (int i = 0; i < 6; i++) { if (uColFx[i] == 0) break; c = colorEffect(uColFx[i], c, a, luv, suv, uColP[i], uColQ[i]); }
    c = clamp(c, 0.0, 1.0);
    if (uKeyType > 0) { float ka = keyAlpha(s.a > 0.0 ? s.rgb / s.a : vec3(0.0)); c = despill(c, ka); a *= ka; }
    a *= maskAlpha(luv);
    if (uSegOn == 1) {
        float m = texture(uSeg, clamp(suv, 0.0, 1.0)).r; // masks are produced upright
        float sa = smoothstep(uSegP.x - 0.15, uSegP.x + 0.15, m);
        a *= uSegP.y > 0.5 ? 1.0 - sa : sa;
    }
    float wl = uWipe * 1.04;
    a *= 1.0 - smoothstep(wl - 0.04, wl, luv.x);
    a *= edge * cellA * uOpacity;
    o = vec4(c * a, a);
}`;

/* ---------------- blend: src layer over dst (both premultiplied) ---------------- */

export const BLEND_FRAG = `#version 300 es
${COMMON}
uniform sampler2D uDst;
uniform sampler2D uLayer;
uniform int uMode;
uniform float uAmount;
float lumB(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)); }
vec3 clipColor(vec3 c) { float l = lumB(c), n = min(min(c.r, c.g), c.b), x = max(max(c.r, c.g), c.b); if (n < 0.0) c = l + (c - l) * l / (l - n + 1e-6); if (x > 1.0) c = l + (c - l) * (1.0 - l) / (x - l + 1e-6); return c; }
vec3 setLum(vec3 c, float l) { return clipColor(c + (l - lumB(c))); }
float satB(vec3 c) { return max(max(c.r, c.g), c.b) - min(min(c.r, c.g), c.b); }
vec3 setSat(vec3 c, float s) {
    float mx = max(max(c.r, c.g), c.b), mn = min(min(c.r, c.g), c.b);
    return mx > mn ? (c - mn) * s / (mx - mn) : vec3(0.0);
}
float softL(float b, float s) {
    if (s <= 0.5) return b - (1.0 - 2.0 * s) * b * (1.0 - b);
    float d = b <= 0.25 ? ((16.0 * b - 12.0) * b + 4.0) * b : sqrt(b);
    return b + (2.0 * s - 1.0) * (d - b);
}
float hardL(float b, float s) { return s <= 0.5 ? b * 2.0 * s : 1.0 - (1.0 - b) * (1.0 - (2.0 * s - 1.0)); }
vec3 B(vec3 b, vec3 s) {
    switch (uMode) {
        case BM_normal: return s;
        case BM_multiply: return b * s;
        case BM_screen: return b + s - b * s;
        case BM_overlay: return vec3(hardL(s.r, b.r), hardL(s.g, b.g), hardL(s.b, b.b));
        case BM_softLight: return vec3(softL(b.r, s.r), softL(b.g, s.g), softL(b.b, s.b));
        case BM_hardLight: return vec3(hardL(b.r, s.r), hardL(b.g, s.g), hardL(b.b, s.b));
        case BM_darken: return min(b, s);
        case BM_lighten: return max(b, s);
        case BM_colorDodge: return vec3(b.r == 0.0 ? 0.0 : s.r >= 1.0 ? 1.0 : min(1.0, b.r / (1.0 - s.r)), b.g == 0.0 ? 0.0 : s.g >= 1.0 ? 1.0 : min(1.0, b.g / (1.0 - s.g)), b.b == 0.0 ? 0.0 : s.b >= 1.0 ? 1.0 : min(1.0, b.b / (1.0 - s.b)));
        case BM_colorBurn: return vec3(b.r >= 1.0 ? 1.0 : s.r <= 0.0 ? 0.0 : 1.0 - min(1.0, (1.0 - b.r) / s.r), b.g >= 1.0 ? 1.0 : s.g <= 0.0 ? 0.0 : 1.0 - min(1.0, (1.0 - b.g) / s.g), b.b >= 1.0 ? 1.0 : s.b <= 0.0 ? 0.0 : 1.0 - min(1.0, (1.0 - b.b) / s.b));
        case BM_add: return min(b + s, 1.0);
        case BM_difference: return abs(b - s);
        case BM_exclusion: return b + s - 2.0 * b * s;
        case BM_hue: return setLum(setSat(s, satB(b)), lumB(b));
        case BM_saturation: return setLum(setSat(b, satB(s)), lumB(b));
        case BM_color: return setLum(s, lumB(b));
        case BM_luminosity: return setLum(b, lumB(s));
    }
    return s;
}
void main() {
    vec2 uv = fbuv(vPos);
    vec4 d = texture(uDst, uv);
    vec4 s = texture(uLayer, uv) * uAmount;
    if (s.a <= 0.0) { o = d; return; }
    if (uMode == BM_normal) { o = s + d * (1.0 - s.a); return; }
    vec3 cs = s.rgb / s.a;
    vec3 cb = d.a > 0.0 ? d.rgb / d.a : vec3(0.0);
    vec3 mixed = (1.0 - d.a) * cs + d.a * clamp(B(cb, cs), 0.0, 1.0);
    o = vec4(s.a * mixed + (1.0 - s.a) * d.rgb, s.a + d.a * (1.0 - s.a));
}`;

/* ---------------- transitions ---------------- */

export const TRANSITION_FRAG = `#version 300 es
${COMMON}
uniform sampler2D uA;
uniform sampler2D uB;
uniform int uType;
uniform float uP;
uniform vec2 uDir;
vec4 A(vec2 uv) { return (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) ? vec4(0.0) : texture(uA, vec2(uv.x, 1.0 - uv.y)); }
vec4 Bt(vec2 uv) { return (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) ? vec4(0.0) : texture(uB, vec2(uv.x, 1.0 - uv.y)); }
vec4 over(vec4 top, vec4 bot) { return top + bot * (1.0 - top.a); }
vec4 blurA(vec2 uv, vec2 dir, float amt) { vec4 s = vec4(0.0); for (int i = -6; i <= 6; i++) s += A(uv + dir * amt * float(i) / 6.0); return s / 13.0; }
vec4 blurB(vec2 uv, vec2 dir, float amt) { vec4 s = vec4(0.0); for (int i = -6; i <= 6; i++) s += Bt(uv + dir * amt * float(i) / 6.0); return s / 13.0; }
vec2 zoomUV(vec2 uv, float z) { return (uv - 0.5) / z + 0.5; }
vec2 rotUV(vec2 uv, float a) { vec2 asp = vec2(uCanvas.x / uCanvas.y, 1.0); vec2 d = (uv - 0.5) * asp; float s = sin(a), c = cos(a); d = mat2(c, -s, s, c) * d; return d / asp + 0.5; }
float iris(float d, float p, float soft) { return smoothstep(p - soft, p + soft, d); }
void main() {
    vec2 uv = vPos / uCanvas;
    float p = clamp(uP, 0.0, 1.0);
    vec2 asp = vec2(uCanvas.x / uCanvas.y, 1.0);
    vec2 dir = uDir;
    vec4 r = mix(A(uv), Bt(uv), p);
    switch (uType) {
        case TR_dissolve: r = mix(A(uv), Bt(uv), p); break;
        case TR_fadeBlack: r = p < 0.5 ? mix(A(uv), vec4(0, 0, 0, 1), p * 2.0) : mix(vec4(0, 0, 0, 1), Bt(uv), p * 2.0 - 1.0); break;
        case TR_fadeWhite: r = p < 0.5 ? mix(A(uv), vec4(1), p * 2.0) : mix(vec4(1), Bt(uv), p * 2.0 - 1.0); break;
        case TR_slide: r = over(Bt(uv + dir * (1.0 - p)), A(uv)); break;
        case TR_push: r = over(Bt(uv + dir * (1.0 - p)), A(uv - dir * p)); break;
        case TR_whip: {
            float k = sin(p * 3.14159);
            vec2 o2 = dir * p;
            r = p < 0.5 ? blurA(uv - o2 * 2.0 * 0.5, dir, k * 0.35) : blurB(uv + dir * (1.0 - p), dir, k * 0.35);
            break;
        }
        case TR_zoomIn: {
            float k = sin(p * 3.14159);
            vec4 a = A(zoomUV(uv, 1.0 + p * 1.5)), b = Bt(zoomUV(uv, 0.6 + 0.4 * p));
            r = mix(a, b, smoothstep(0.35, 0.65, p));
            vec4 bl = vec4(0.0); for (int i = 0; i < 8; i++) { float z = 1.0 + k * 0.08 * float(i); bl += mix(A(zoomUV(uv, (1.0 + p * 1.5) * z)), Bt(zoomUV(uv, (0.6 + 0.4 * p) * z)), smoothstep(0.35, 0.65, p)); }
            r = mix(r, bl / 8.0, k * 0.8);
            break;
        }
        case TR_zoomOut: {
            vec4 a = A(zoomUV(uv, 1.0 - p * 0.6)), b = Bt(zoomUV(uv, 2.5 - 1.5 * p));
            r = mix(a, b, smoothstep(0.35, 0.65, p));
            break;
        }
        case TR_spin: {
            vec2 u2 = rotUV(uv, p < 0.5 ? p * 3.14159 : (p - 1.0) * 3.14159);
            float z = 1.0 + sin(p * 3.14159) * 0.6;
            u2 = zoomUV(u2, 1.0 / z);
            r = p < 0.5 ? A(u2) : Bt(u2);
            break;
        }
        case TR_bounce: {
            float q = 1.0 - p;
            float b = abs(cos(q * 9.0)) * q * q;
            r = over(Bt(uv + dir * b), A(uv));
            break;
        }
        case TR_swipe: {
            float d = dot(uv - 0.5, -dir) + 0.5;
            float m = smoothstep(p * 1.2 - 0.2, p * 1.2, d);
            r = mix(Bt(uv + dir * 0.08 * (1.0 - p)), A(uv - dir * 0.08 * p), m);
            break;
        }
        case TR_glitch: {
            float k = sin(p * 3.14159);
            float row = floor(uv.y * 30.0), fr = floor(uTime * 30.0);
            vec2 u2 = uv + vec2((hash21(vec2(row, fr)) - 0.5) * 0.3 * k * step(0.6, hash21(vec2(fr, row * 0.3))), 0.0);
            vec4 base = p < 0.5 ? A(u2) : Bt(u2);
            vec4 rs = p < 0.5 ? A(u2 + vec2(0.03 * k, 0.0)) : Bt(u2 + vec2(0.03 * k, 0.0));
            vec4 bs = p < 0.5 ? A(u2 - vec2(0.03 * k, 0.0)) : Bt(u2 - vec2(0.03 * k, 0.0));
            r = vec4(rs.r, base.g, bs.b, base.a);
            break;
        }
        case TR_flash: { float k = 1.0 - abs(p - 0.5) * 2.0; r = mix(p < 0.5 ? A(uv) : Bt(uv), vec4(1.0), pow(k, 1.5)); break; }
        case TR_blur: {
            float k = sin(p * 3.14159) * 0.06;
            vec4 sa = vec4(0.0), sb = vec4(0.0);
            for (int i = -4; i <= 4; i++) for (int j = -4; j <= 4; j++) { vec2 o2 = vec2(float(i), float(j)) * k / 4.0 / asp; sa += A(uv + o2); sb += Bt(uv + o2); }
            r = mix(sa, sb, smoothstep(0.3, 0.7, p)) / 81.0;
            break;
        }
        case TR_rgbSplit: {
            float k = sin(p * 3.14159) * 0.06;
            vec4 m0 = mix(A(uv), Bt(uv), p);
            r = vec4(mix(A(uv + dir * k), Bt(uv + dir * k), p).r, m0.g, mix(A(uv - dir * k), Bt(uv - dir * k), p).b, m0.a);
            break;
        }
        case TR_filmBurn: {
            float n = fbm(uv * 3.0 + vec2(uTime * 0.4, 0.0));
            float k = sin(p * 3.14159);
            vec3 burn = mix(vec3(1.0, 0.4, 0.05), vec3(1.0, 0.95, 0.85), n);
            vec4 m0 = mix(A(uv), Bt(uv), smoothstep(0.35, 0.65, p));
            r = vec4(m0.rgb + burn * smoothstep(0.3, 0.9, n + k * 0.6) * k * 1.4, m0.a);
            break;
        }
        case TR_lightLeak: {
            float k = sin(p * 3.14159);
            float n = fbm(uv * vec2(1.2, 2.0) + vec2(p * 2.0, 0.0));
            vec4 m0 = mix(A(uv), Bt(uv), smoothstep(0.3, 0.7, p));
            r = vec4(m0.rgb + vec3(1.0, 0.6, 0.3) * k * smoothstep(0.2, 0.9, n + uv.x * 0.5) * 1.3, m0.a);
            break;
        }
        case TR_shake: {
            float k = sin(p * 3.14159);
            vec2 o2 = vec2(sin(p * 80.0), cos(p * 67.0)) * 0.03 * k;
            r = mix(A(uv + o2), Bt(uv + o2), smoothstep(0.4, 0.6, p));
            break;
        }
        case TR_wipe: {
            float d = dot(uv - 0.5, -dir) + 0.5;
            r = mix(Bt(uv), A(uv), smoothstep(p * 1.04 - 0.02, p * 1.04, d));
            break;
        }
        case TR_circle: { float d = length((uv - 0.5) * asp) / length(0.5 * asp); r = mix(Bt(uv), A(uv), iris(d, p, 0.02)); break; }
        case TR_diamond: { vec2 d2 = abs(uv - 0.5) * asp; float d = (d2.x + d2.y) / (0.5 * asp.x + 0.5); r = mix(Bt(uv), A(uv), iris(d, p, 0.02)); break; }
        case TR_heart: {
            vec2 q = (uv - 0.5) * asp;
            float s = max(p * 2.2, 1e-3);
            float d = sdHeart(vec2(q.x, -q.y) / s + vec2(0.0, 0.5));
            r = mix(Bt(uv), A(uv), smoothstep(-0.01, 0.01, d));
            break;
        }
        case TR_clock: {
            vec2 d = (uv - 0.5) * asp;
            float a = atan(d.x, -d.y) / 6.2831853 + 0.5;
            r = mix(Bt(uv), A(uv), smoothstep(p - 0.005, p + 0.005, a));
            break;
        }
        case TR_luma: { float l = luma(A(uv).rgb) * 0.9 + 0.05; float q = p * 1.2 - 0.1; r = mix(Bt(uv), A(uv), smoothstep(q - 0.1, q + 0.1, l)); break; }
        case TR_cube: {
            vec2 ax = abs(dir.x) > 0.5 ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
            float s = dot(uv, ax);
            float persp = 0.35;
            float edge = 1.0 - p;
            vec4 res;
            if (s < edge) {
                float u = s / max(edge, 1e-3);
                float sc = 1.0 - persp * p * u;
                vec2 u2 = uv; if (ax.x > 0.5) { u2.x = u; u2.y = (uv.y - 0.5) / sc + 0.5; } else { u2.y = u; u2.x = (uv.x - 0.5) / sc + 0.5; }
                res = A(u2) * (1.0 - 0.4 * p);
            } else {
                float u = (s - edge) / max(p, 1e-3);
                float sc = 1.0 - persp * (1.0 - p) * (1.0 - u);
                vec2 u2 = uv; if (ax.x > 0.5) { u2.x = u; u2.y = (uv.y - 0.5) / sc + 0.5; } else { u2.y = u; u2.x = (uv.x - 0.5) / sc + 0.5; }
                res = Bt(u2) * (0.6 + 0.4 * p);
            }
            if (dot(dir, vec2(1.0, 1.0)) < 0.0) {
                // mirrored direction: swap the sides
                float s2 = 1.0 - s; float e2 = p;
                if (s2 < 1.0 - p) { float u = s2 / max(1.0 - p, 1e-3); float sc = 1.0 - persp * p * u; vec2 u2 = uv; if (ax.x > 0.5) { u2.x = 1.0 - u; u2.y = (uv.y - 0.5) / sc + 0.5; } else { u2.y = 1.0 - u; u2.x = (uv.x - 0.5) / sc + 0.5; } res = A(u2) * (1.0 - 0.4 * p); }
                else { float u = (s2 - (1.0 - p)) / max(e2, 1e-3); float sc = 1.0 - persp * (1.0 - p) * (1.0 - u); vec2 u2 = uv; if (ax.x > 0.5) { u2.x = 1.0 - u; u2.y = (uv.y - 0.5) / sc + 0.5; } else { u2.y = 1.0 - u; u2.x = (uv.x - 0.5) / sc + 0.5; } res = Bt(u2) * (0.6 + 0.4 * p); }
            }
            r = res;
            break;
        }
        case TR_flip: {
            float a = p * 3.14159;
            float w = abs(cos(a));
            bool front = p < 0.5;
            vec2 u2 = uv;
            if (abs(dir.x) > 0.5) { u2.x = (uv.x - 0.5) / max(w, 1e-3) + 0.5; float pz = 1.0 + 0.3 * sin(a) * (uv.x - 0.5) * sign(dir.x); u2.y = (uv.y - 0.5) * pz + 0.5; }
            else { u2.y = (uv.y - 0.5) / max(w, 1e-3) + 0.5; float pz = 1.0 + 0.3 * sin(a) * (uv.y - 0.5) * sign(dir.y); u2.x = (uv.x - 0.5) * pz + 0.5; }
            r = front ? A(u2) : Bt(u2);
            r.rgb *= 0.7 + 0.3 * w;
            break;
        }
        case TR_pageTurn: {
            vec2 n = normalize(vec2(1.0, 0.6));
            float d = dot(uv - vec2(1.0, 1.0) + n * (p * 2.4), n);
            if (d > 0.0) r = Bt(uv);
            else if (d > -0.12) {
                vec2 fold = uv - n * (2.0 * d);
                vec4 back = A(fold);
                r = back.a > 0.0 ? vec4(mix(back.rgb, vec3(0.92), 0.65) * (0.75 + 2.0 * -d), 1.0) : A(uv);
            } else r = A(uv);
            r.rgb *= 1.0 - 0.25 * smoothstep(0.0, 0.08, d) * smoothstep(0.2, 0.0, d);
            break;
        }
    }
    o = r;
}`;

/* ---------------- full-frame post passes ---------------- */

export const POST_FRAG = `#version 300 es
${COMMON}
uniform sampler2D uTex;
uniform sampler2D uTex2;
uniform int uMode;
uniform vec4 uP;
uniform vec4 uQ;
void main() {
    vec2 uv = fbuv(vPos);
    vec2 px = 1.0 / uCanvas;
    switch (uMode) {
        case PO_blurH: case PO_blurV: {
            vec2 dir = uMode == PO_blurH ? vec2(px.x, 0.0) : vec2(0.0, px.y);
            float sigma = max(uP.x, 0.5);
            float step2 = max(1.0, sigma / 6.0);
            vec4 s = vec4(0.0); float ws = 0.0;
            for (int i = -18; i <= 18; i++) {
                float x = float(i) * step2;
                float w = exp(-x * x / (2.0 * sigma * sigma));
                s += texture(uTex, uv + dir * x) * w; ws += w;
            }
            o = s / ws; return;
        }
        case PO_zoomBlur: {
            vec2 c = vec2(uP.y, 1.0 - uP.z);
            vec4 s = vec4(0.0);
            for (int i = 0; i < 24; i++) { float k = 1.0 - uP.x * 0.3 * float(i) / 23.0; s += texture(uTex, c + (uv - c) * k); }
            o = s / 24.0; return;
        }
        case PO_radialBlur: {
            vec2 c = vec2(uP.y, 1.0 - uP.z);
            vec2 asp = vec2(uCanvas.x / uCanvas.y, 1.0);
            vec4 s = vec4(0.0);
            for (int i = 0; i < 24; i++) {
                float a = (float(i) / 23.0 - 0.5) * uP.x * 0.35;
                vec2 d = (uv - c) * asp; float sn = sin(a), cs = cos(a);
                s += texture(uTex, c + (mat2(cs, -sn, sn, cs) * d) / asp);
            }
            o = s / 24.0; return;
        }
        case PO_threshold: { vec4 c = texture(uTex, uv); vec3 rgb = c.a > 0.0 ? c.rgb / c.a : vec3(0.0); float l = luma(rgb); o = vec4(rgb * smoothstep(uP.x, uP.x + 0.15, l), 1.0) * c.a; return; }
        case PO_combineTilt: {
            vec4 orig = texture(uTex, uv), bl = texture(uTex2, uv);
            float y = vPos.y / uCanvas.y;
            float m = smoothstep(uP.z, uP.z + 0.18, abs(y - uP.y));
            o = mix(orig, bl, m); return;
        }
        case PO_combineRegion: {
            vec2 q = vPos / uCanvas;
            vec2 d = abs(q - uP.xy) - uP.zw * 0.5;
            float inside = 1.0 - smoothstep(-0.01, 0.01, max(d.x, d.y));
            vec4 orig = texture(uTex, uv);
            vec4 rep = texture(uTex2, uv);
            if (uQ.x > 0.5) { float n = 28.0; vec2 cell = (floor(vPos / n) + 0.5) * n; rep = texture(uTex, fbuv(cell)); }
            o = mix(orig, rep, inside); return;
        }
        case PO_combineGlow: { vec4 orig = texture(uTex, uv), g = texture(uTex2, uv); o = vec4(orig.rgb + g.rgb * uP.x * 1.6, orig.a); return; }
        case PO_combineSharpen: { vec4 orig = texture(uTex, uv), bl = texture(uTex2, uv); o = vec4(clamp(orig.rgb + (orig.rgb - bl.rgb) * uP.x * 2.5, 0.0, orig.a), orig.a); return; }
        case PO_denoise: {
            vec4 c0 = texture(uTex, uv);
            vec4 s = vec4(0.0); float ws = 0.0;
            float sr = 0.04 + uP.x * 0.12;
            for (int i = -3; i <= 3; i++) for (int j = -3; j <= 3; j++) {
                vec4 c = texture(uTex, uv + vec2(float(i), float(j)) * px * 1.5);
                float w = exp(-float(i * i + j * j) / 8.0) * exp(-dot(c.rgb - c0.rgb, c.rgb - c0.rgb) / (2.0 * sr * sr));
                s += c * w; ws += w;
            }
            o = mix(c0, s / ws, clamp(uP.x * 1.2, 0.0, 1.0)); return;
        }
        case PO_copy: o = texture(uTex, uv); return;
        case PO_darken: { vec4 c = texture(uTex, uv); o = vec4(c.rgb * uP.x, c.a); return; }
    }
    o = texture(uTex, uv);
}`;

/* ---------------- background fill ---------------- */

export const BG_FRAG = `#version 300 es
${COMMON}
uniform int uMode;
uniform vec3 uC1;
uniform vec3 uC2;
uniform float uAngle;
void main() {
    if (uMode == 0) { o = vec4(0.0); return; }
    if (uMode == 1) { o = vec4(uC1, 1.0); return; }
    vec2 uv = vPos / uCanvas - 0.5;
    float a = radians(uAngle);
    float t = dot(uv, vec2(sin(a), -cos(a))) + 0.5;
    o = vec4(mix(uC1, uC2, clamp(t, 0.0, 1.0)), 1.0);
}`;

/* ---------------- output (screen / export), optional checkerboard ---------------- */

export const OUT_FRAG = `#version 300 es
${COMMON}
uniform sampler2D uTex;
uniform int uChecker;
void main() {
    vec4 c = texture(uTex, fbuv(vPos));
    if (uChecker == 1) {
        float k = mod(floor(vPos.x / 16.0) + floor(vPos.y / 16.0), 2.0);
        vec3 bg = mix(vec3(0.16), vec3(0.22), k);
        o = vec4(c.rgb + bg * (1.0 - c.a), 1.0);
        return;
    }
    o = c;
}`;

export const SHADER_IDS = { FX_IDS, TR_IDS };
