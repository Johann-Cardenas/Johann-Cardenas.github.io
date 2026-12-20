/* ============================================================
   Cutline — on-device vision models (opt-in), MediaPipe Tasks.

   Person cutout (selfie segmenter), tap-to-select object masks
   (interactive segmenter, "magic touch"), and face boxes (BlazeFace
   short range) for face-aware zoom, reframing and privacy blur.
   Models load from Google's model bucket on first use; frames never
   leave the page.
   ============================================================ */

const TASKS = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18';
const MODELS = {
    selfie: 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite',
    touch: 'https://storage.googleapis.com/mediapipe-models/interactive_segmenter/magic_touch/float32/1/magic_touch.tflite',
    face: 'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite'
};

let vision = null, mp = null;
const tasks = {};

async function fileset() {
    if (vision) return vision;
    mp = await import(/* @vite-ignore */ `${TASKS}/vision_bundle.mjs`);
    vision = await mp.FilesetResolver.forVisionTasks(`${TASKS}/wasm`);
    return vision;
}

async function make(kind) {
    if (tasks[kind]) return tasks[kind];
    const v = await fileset();
    const base = (delegate) => ({ modelAssetPath: MODELS[kind], delegate });
    const create = async (delegate) => {
        if (kind === 'selfie') return mp.ImageSegmenter.createFromOptions(v, { baseOptions: base(delegate), runningMode: 'IMAGE', outputConfidenceMasks: true, outputCategoryMask: false });
        if (kind === 'touch') return mp.InteractiveSegmenter.createFromOptions(v, { baseOptions: base(delegate), outputConfidenceMasks: true, outputCategoryMask: false });
        if (kind === 'face') return mp.FaceDetector.createFromOptions(v, { baseOptions: base(delegate), runningMode: 'IMAGE', minDetectionConfidence: 0.5 });
        return null;
    };
    try { tasks[kind] = await create('GPU'); } catch { tasks[kind] = await create('CPU'); }
    return tasks[kind];
}

export const loaded = (kind) => !!tasks[kind];
export const preload = (kind) => make(kind);

function toMask(maskObj) {
    const w = maskObj.width, h = maskObj.height;
    const f = maskObj.getAsFloat32Array();
    const data = new Uint8Array(w * h);
    for (let i = 0; i < f.length; i++) data[i] = Math.max(0, Math.min(255, Math.round(f[i] * 255)));
    return { data, w, h };
}

/** Person probability mask for an image/video/bitmap source. */
export async function personMask(image) {
    const seg = await make('selfie');
    let out = null;
    seg.segment(image, (r) => { if (r.confidenceMasks && r.confidenceMasks.length) out = toMask(r.confidenceMasks[r.confidenceMasks.length - 1]); });
    return out;
}

/** Object mask around a tapped point (x, y in 0..1). */
export async function objectMask(image, x, y) {
    const seg = await make('touch');
    let out = null;
    seg.segment(image, { keypoint: { x, y } }, (r) => { if (r.confidenceMasks && r.confidenceMasks.length) out = toMask(r.confidenceMasks[0]); });
    return out;
}

/** Face boxes as fractions of the frame: [{x, y, w, h, score}] */
export async function faces(image) {
    const det = await make('face');
    const r = det.detect(image);
    const W = image.videoWidth || image.displayWidth || image.width, H = image.videoHeight || image.displayHeight || image.height;
    return (r.detections || []).map((d) => ({ x: d.boundingBox.originX / W, y: d.boundingBox.originY / H, w: d.boundingBox.width / W, h: d.boundingBox.height / H, score: d.categories && d.categories[0] ? d.categories[0].score : 0 }));
}

/** Centroid and area of a mask (for reframing on a cut-out subject). */
export function maskCentroid(m, threshold = 128) {
    let sx = 0, sy = 0, n = 0;
    for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) if (m.data[y * m.w + x] >= threshold) { sx += x; sy += y; n++; }
    return n ? { x: sx / n / m.w, y: sy / n / m.h, area: n / (m.w * m.h) } : null;
}
