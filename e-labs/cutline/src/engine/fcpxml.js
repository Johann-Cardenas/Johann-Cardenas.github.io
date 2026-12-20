/* ============================================================
   Cutline — project interchange: FCPXML 1.10 (Final Cut Pro, and
   DaVinci Resolve / Premiere through their FCPXML importers).

   What carries over: the main track as the spine (clips, gaps), media
   overlays and audio as connected clips on lanes, source in/out,
   markers. What does not, and is said so in the file: effects,
   grades, transitions, keyframes, speed curves (constant speed is
   kept as a rate conform), and text, which becomes a marker holding
   its words so nothing typed is lost.
   ============================================================ */

import { mainTrack, trackById, projectDuration } from './project.js';
import { mainClips } from './timeline.js';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function toFCPXML(p, { fileNames = {} } = {}) {
    const fps = p.canvas.fps;
    const rt = (t) => `${Math.round(t * fps)}/${fps}s`;
    const fmtId = 'r1';
    const assets = new Map();
    let rid = 2;
    for (const c of p.clips) {
        if (!c.mediaId || assets.has(c.mediaId)) continue;
        const m = p.media[c.mediaId];
        if (!m || m.kind === 'image' && false) continue;
        assets.set(c.mediaId, { id: `r${rid++}`, m });
    }
    const lines = [];
    lines.push('<?xml version="1.0" encoding="UTF-8"?>');
    lines.push('<!DOCTYPE fcpxml>');
    lines.push('<!-- Exported by Cutline. Effects, grades, transitions, keyframes and speed curves are not carried over; text clips are exported as markers. Relink media by file name. -->');
    lines.push('<fcpxml version="1.10">');
    lines.push('  <resources>');
    lines.push(`    <format id="${fmtId}" name="FFVideoFormatRateUndefined" frameDuration="1/${fps}s" width="${p.canvas.width}" height="${p.canvas.height}"/>`);
    for (const { id, m } of assets.values()) {
        const name = fileNames[m.id] || m.name;
        const dur = m.kind === 'image' ? '0s' : rt(m.duration || 0);
        lines.push(`    <asset id="${id}" name="${esc(name)}" start="0s" duration="${dur}" hasVideo="${m.kind === 'audio' ? 0 : 1}" hasAudio="${m.hasAudio || m.kind === 'audio' ? 1 : 0}" format="${fmtId}">`);
        lines.push(`      <media-rep kind="original-media" src="file:./${encodeURI(name)}"/>`);
        lines.push('    </asset>');
    }
    lines.push('  </resources>');
    lines.push('  <library>');
    lines.push('    <event name="Cutline">');
    lines.push(`      <project name="${esc(p.name)}">`);
    lines.push(`        <sequence format="${fmtId}" duration="${rt(projectDuration(p))}" tcStart="0s" tcFormat="NDF" audioLayout="stereo" audioRate="48k">`);
    lines.push('          <spine>');
    const main = mainClips(p);
    const others = p.clips.filter((c) => c.trackId !== mainTrack(p).id);
    const laneOf = (c) => {
        const t = trackById(p, c.trackId);
        const idx = p.tracks.indexOf(t);
        const mainIdx = p.tracks.findIndex((x) => x.kind === 'main');
        return t.kind === 'audio' ? -(idx - mainIdx) : mainIdx - idx;
    };
    let t = 0;
    const emitConnected = (parent, parentOffset, parentStart, indent) => {
        for (const c of others) {
            if (c._done) continue;
            const inside = c.start >= parentOffset - 1e-6 && c.start < parentOffset + parent.duration - 1e-6;
            if (!inside) continue;
            c._done = true;
            const off = rt(parentStart + (c.start - parentOffset));
            if (c.mediaId && assets.has(c.mediaId)) {
                const a = assets.get(c.mediaId);
                lines.push(`${indent}<asset-clip ref="${a.id}" lane="${laneOf(c)}" offset="${off}" name="${esc(c.label || a.m.name)}" start="${rt(c.in || 0)}" duration="${rt(c.duration)}"/>`);
            } else if (c.kind === 'text' || c.kind === 'caption') {
                const words = c.kind === 'text' ? c.text.content : (c.words || []).map((w) => w.w).join(' ');
                lines.push(`${indent}<marker start="${off}" duration="${rt(c.duration)}" value="${esc(words)}"/>`);
            }
        }
    };
    for (const c of main) {
        if (c.start - t > 1e-6) {
            lines.push(`            <gap name="Gap" offset="${rt(t)}" start="0s" duration="${rt(c.start - t)}"/>`);
        }
        const a = c.mediaId && assets.get(c.mediaId);
        if (a) {
            const rate = c.speed && c.speed.mode === 'constant' && c.speed.value !== 1 ? c.speed.value : 1;
            lines.push(`            <asset-clip ref="${a.id}" offset="${rt(c.start)}" name="${esc(c.label || a.m.name)}" start="${rt(c.in || 0)}" duration="${rt(c.duration)}">`);
            if (rate !== 1) lines.push(`              <timeMap><timept time="0s" value="${rt(c.in || 0)}" interp="linear"/><timept time="${rt(c.duration)}" value="${rt(c.out)}" interp="linear"/></timeMap>`);
            emitConnected(c, c.start, c.in || 0, '              ');
            for (const mk of p.markers.filter((m) => m.t >= c.start && m.t < c.start + c.duration)) {
                lines.push(`              <marker start="${rt((c.in || 0) + mk.t - c.start)}" duration="1/${fps}s" value="${esc(mk.label || 'Marker')}"/>`);
            }
            lines.push('            </asset-clip>');
        } else {
            lines.push(`            <gap name="${esc(c.label || c.kind)}" offset="${rt(c.start)}" start="0s" duration="${rt(c.duration)}">`);
            emitConnected(c, c.start, 0, '              ');
            lines.push('            </gap>');
        }
        t = c.start + c.duration;
    }
    // connected clips beyond the end of the spine hang off a trailing gap
    const left = others.filter((c) => !c._done);
    if (left.length) {
        const end = Math.max(...left.map((c) => c.start + c.duration));
        const gap = { duration: end - t };
        lines.push(`            <gap name="Gap" offset="${rt(t)}" start="0s" duration="${rt(end - t)}">`);
        emitConnected(gap, t, 0, '              ');
        lines.push('            </gap>');
    }
    for (const c of others) delete c._done;
    lines.push('          </spine>');
    lines.push('        </sequence>');
    lines.push('      </project>');
    lines.push('    </event>');
    lines.push('  </library>');
    lines.push('</fcpxml>');
    return lines.join('\n') + '\n';
}
