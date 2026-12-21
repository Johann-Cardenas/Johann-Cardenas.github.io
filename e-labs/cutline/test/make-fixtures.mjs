/* Cutline — camera-like source clips for the export harness.

   node test/make-fixtures.mjs            (needs ffmpeg on PATH, or FFMPEG=path)

   The browser's own encoder cannot make what phones make: B-frames
   (composition offsets and an edit list), 29.97 fps in a 600 timescale,
   variable frame rate, HEVC, a portrait clip stored landscape with a
   rotation, a ten-second GOP. ffmpeg can. Each clip carries its frame
   index as a barcode (fixture-pattern.js) and a stereo AAC track, and
   is written to test/fixtures/ (not committed). manifest.json lists
   them for export-harness.html. */

import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderFrame } from './fixture-pattern.js';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, 'fixtures');
mkdirSync(outDir, { recursive: true });
if (!existsSync(join(outDir, '.gitignore'))) writeFileSync(join(outDir, '.gitignore'), '*\n!.gitignore\n');
const FFMPEG = process.env.FFMPEG || 'ffmpeg';

const W = 1080, H = 1920;

/* name, frames, input rate, encoder args, optional video filter, timestamps */
const FIXTURES = [
    { name: 'iphone_h264_2997_bframes', note: 'H.264 High, 3 B-frames, 29.97 fps in a 600 timescale, moov at the end (as an iPhone writes it)', frames: 180, rate: '30000/1001', fps: 30000 / 1001,
        args: ['-c:v', 'libx264', '-profile:v', 'high', '-bf', '3', '-g', '30', '-crf', '14', '-preset', 'fast', '-video_track_timescale', '600'] },
    { name: 'vfr_jitter_drops', note: 'variable frame rate: ±5 ms jitter on every frame and two dropped frames, B-frames, 90 kHz timescale', frames: 180, rate: '30', fps: 30, vfr: true,
        args: ['-c:v', 'libx264', '-profile:v', 'high', '-bf', '2', '-g', '30', '-crf', '14', '-preset', 'fast', '-vsync', 'passthrough', '-video_track_timescale', '90000'],
        // frame N at N/30 s, ±5 ms, and frames 60 and 121 lost (the timestamps after them jump by two intervals)
        filter: "setpts='(N/30 + 0.005*sin(N*1.7) + gte(N,60)/30 + gte(N,120)/30)/TB'" },
    { name: 'hevc_60_bframes', note: 'HEVC Main, 60 fps, B-frames, hvc1 tag, 600 timescale (as an iPhone writes 60 fps)', frames: 240, rate: '60', fps: 60,
        args: ['-c:v', 'libx265', '-tag:v', 'hvc1', '-x265-params', 'bframes=4:keyint=60:crf=16:log-level=error', '-preset', 'fast', '-video_track_timescale', '600'] },
    { name: 'portrait_stored_landscape_rot90', note: 'portrait clip stored 1920x1080 with a 90° display rotation (how phones store portrait video)', frames: 120, rate: '30', fps: 30, rotate: 90,
        args: ['-c:v', 'libx264', '-profile:v', 'high', '-bf', '2', '-g', '30', '-crf', '14', '-preset', 'fast'],
        filter: 'transpose=2' },
    { name: 'pal25_long_gop', note: '25 fps, one keyframe every 10 s, B-frames (screen recorders and some cameras)', frames: 250, rate: '25', fps: 25,
        args: ['-c:v', 'libx264', '-profile:v', 'high', '-bf', '3', '-g', '250', '-keyint_min', '250', '-sc_threshold', '0', '-crf', '14', '-preset', 'fast'] },
    // what an iPhone records by default (HDR on, High Efficiency): HEVC Main 10, HLG over BT.2020, in a QuickTime
    // .mov, portrait stored landscape with a rotation. The 8-bit HEVC clip above did not exercise any of that.
    { name: 'iphone_hevc10_hlg_portrait', ext: 'mov', note: 'HEVC Main 10, HLG / BT.2020, .mov, portrait via rotation, B-frames, 600 timescale (iPhone default with HDR on)', frames: 150, rate: '30', fps: 30, rotate: 90,
        pix: 'yuv420p10le', color: ['-color_primaries', 'bt2020', '-color_trc', 'arib-std-b67', '-colorspace', 'bt2020nc'],
        args: ['-c:v', 'libx265', '-tag:v', 'hvc1', '-x265-params', 'bframes=3:keyint=30:crf=14:log-level=error:colorprim=bt2020:transfer=arib-std-b67:colormatrix=bt2020nc', '-preset', 'fast', '-video_track_timescale', '600'],
        filter: 'transpose=2' },
    // the heaviest thing an iPhone records: 4K60 HDR (portrait 2160x3840 shown, stored 3840x2160 + rotation)
    { name: 'iphone_4k60_hevc10_hlg', ext: 'mov', note: '4K 60 fps HEVC Main 10 HLG .mov, portrait via rotation (iPhone 4K60 with HDR on)', frames: 180, rate: '60', fps: 60, rotate: 90, w: 2160, h: 3840,
        pix: 'yuv420p10le', color: ['-color_primaries', 'bt2020', '-color_trc', 'arib-std-b67', '-colorspace', 'bt2020nc'],
        args: ['-c:v', 'libx265', '-tag:v', 'hvc1', '-x265-params', 'bframes=3:keyint=60:crf=18:log-level=error:colorprim=bt2020:transfer=arib-std-b67:colormatrix=bt2020nc', '-preset', 'ultrafast', '-video_track_timescale', '600'],
        filter: 'transpose=2' },
    { name: 'h264_60_bframes', note: 'H.264 High, 60 fps, B-frames (Android 60 fps)', frames: 240, rate: '60', fps: 60,
        args: ['-c:v', 'libx264', '-profile:v', 'high', '-bf', '3', '-g', '60', '-crf', '14', '-preset', 'fast'] }
];

function encode(f) {
    return new Promise((resolve, reject) => {
        const file = join(outDir, f.name + '.' + (f.ext || 'mp4'));
        const seconds = f.frames / f.fps + 0.2;
        const args = ['-hide_banner', '-loglevel', 'error', '-y',
            '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${f.w || W}x${f.h || H}`, '-r', f.rate, '-i', 'pipe:0',
            '-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=48000:duration=${seconds.toFixed(2)}`,
            '-map', '0:v', '-map', '1:a', '-ac', '2', '-c:a', 'aac', '-b:a', '128k', '-shortest',
            ...(f.filter ? ['-vf', f.filter] : []), '-pix_fmt', f.pix || 'yuv420p', ...(f.color || ['-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709']),
            ...f.args, file];
        const p = spawn(FFMPEG, args, { stdio: ['pipe', 'inherit', 'inherit'] });
        p.on('error', reject);
        p.on('close', (code) => (code === 0 ? resolve(file) : reject(new Error(`ffmpeg exited ${code} for ${f.name}`))));
        let k = 0;
        const pump = () => {
            while (k < f.frames) {
                const ok = p.stdin.write(Buffer.from(renderFrame(k, f.w || W, f.h || H).buffer));
                k++;
                if (!ok) { p.stdin.once('drain', pump); return; }
            }
            p.stdin.end();
        };
        pump();
    });
}

const only = process.argv[2];
const manifest = [];
for (const f of FIXTURES) {
    manifest.push({ name: f.name, note: f.note, file: f.name + '.' + (f.ext || 'mp4'), hdr: !!f.pix, frames: f.frames, fps: f.fps, w: f.w || W, h: f.h || H, rotate: f.rotate || 0, vfr: !!f.vfr });
    if (only && !f.name.includes(only)) continue;
    const t0 = Date.now();
    const file = await encode(f);
    if (f.rotate) {
        // the rotation does not survive an encode with a filter in ffmpeg 4.2, so it is set in a copy pass. ffmpeg
        // writes the matrix for the opposite turn of its 'rotate' tag (written 270 reads back 90, clockwise to
        // display); checked by decoding with autorotate: 1080x1920 with the barcode guard top left.
        const tmp = file.replace(/\.(mp4|mov)$/, '.tmp.$1');
        execFileSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-i', file, '-c', 'copy', '-metadata:s:v:0', `rotate=${(360 - f.rotate) % 360}`, tmp]);
        renameSync(tmp, file);
    }
    console.log(`${f.name}: ${f.frames} frames in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}
writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 1));
