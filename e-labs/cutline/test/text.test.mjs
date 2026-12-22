/* Titles (v1.8, D46-D47): rich text, wrapping, glyph placement, text on a
   path, per-unit animator timing and the fonts an export must load. The
   raster only paints what these functions place, so this is where a
   misplaced glyph or a late letter would be caught. A fake monospace font
   (every character 10 px, space 10 px) makes every width exact. */

import { group, check, checkNear } from './harness.mjs';
import * as TX from '../src/engine/textlayout.js';
import { FONTS, fontDef, googleFontsUrl, nearestWeight, TEXT_PRESETS, SHAPES } from '../src/engine/catalog.js';
import { applyTextStyle, placeTextTemplate, TEXT_TEMPLATES } from '../src/engine/templates.js';
import { createProject, createClip, migrate, defaultText } from '../src/engine/project.js';
import { planFrame } from '../src/engine/frameplan.js';
import * as TL from '../src/engine/timeline.js';

const mono = (s) => TX.graphemes(s).length * 10;

export default function run() {
    group('titles: characters, case and rich text');
    {
        check('an emoji with a skin tone is one character', TX.graphemes('a👍🏽b').length === 3);
        check('title case', TX.applyCase('hello big WORLD', 'title') === 'Hello Big World');
        check('lower and upper case', TX.applyCase('MiXeD', 'lower') === 'mixed' && TX.applyCase('MiXeD', 'upper') === 'MIXED');
        check('old projects: uppercase switch still means upper case', TX.textCase({ uppercase: true, case: 'none' }) === 'upper');
        check('case wins over the old switch', TX.textCase({ uppercase: true, case: 'lower' }) === 'lower');
        const p = TX.parseRich('the *big* idea');
        check('stars mark an accented word', p.length === 1 && p[0].map((w) => `${w.text}:${w.accent ? 1 : 0}`).join(' ') === 'the:0 big:1 idea:0', JSON.stringify(p));
        const glued = TX.parseRich('un*believ*able');
        check('an accent inside a word stays glued to it', glued[0].length === 3 && glued[0][1].glue && glued[0][2].glue && glued[0][1].accent, JSON.stringify(glued));
        check('plain text drops the markup', TX.plainText('un*believ*able *now*') === 'unbelievable now');
        check('a backslash keeps a literal star', TX.plainText('5 \\* 3') === '5 * 3');
        check('runs of spaces collapse', TX.plainText('a    b') === 'a b');
        check('paragraphs survive', TX.parseRich('one\ntwo').length === 2);
        check('unit counts: letters, words', TX.unitCount('ab cd', 'char') === 4 && TX.unitCount('ab cd\nef', 'word') === 3);
        check('a glued accent does not make an extra word', TX.unitCount('un*believ*able', 'word') === 1);
    }

    group('titles: lines');
    {
        const L = TX.layoutText(TX.parseRich('aa bb cc'), mono, { maxW: 50, lineH: 20, align: 'left' });
        check('wraps at the width', L.lines.length === 2 && L.lines[0].words.length === 2, JSON.stringify(L.lines.map((l) => l.words.map((w) => w.text))));
        checkNear('second line starts at the left', L.lines[1].words[0].x, 0, 1e-9);
        checkNear('line middles are a line height apart', L.lines[1].y - L.lines[0].y, 20, 1e-9);
        check('glyphs are numbered across the block', L.glyphs.map((g) => g.char).join() === '0,1,2,3,4,5' && L.chars === 6 && L.words === 3);
        checkNear('glyph x from prefix widths', L.glyphs[3].x, 40, 1e-9);
        const C = TX.layoutText(TX.parseRich('aa bb cc'), mono, { maxW: 50, lineH: 20, align: 'center' });
        checkNear('centred: the short line is inset by half the difference', C.lines[1].words[0].x, (50 - 20) / 2, 1e-9);
        const R = TX.layoutText(TX.parseRich('aa bb cc'), mono, { maxW: 50, lineH: 20, align: 'right' });
        checkNear('right aligned: the short line ends at the block edge', R.lines[1].words[0].x + R.lines[1].words[0].w, 50, 1e-9);
        const J = TX.layoutText(TX.parseRich('a b c dddd'), mono, { maxW: 50, lineH: 20, align: 'justify' });
        check('justify spreads all but the last line', Math.abs(J.lines[0].words.at(-1).x + J.lines[0].words.at(-1).w - J.width) < 1e-9);
        const G = TX.layoutText(TX.parseRich('un*believ*able'), mono, { maxW: 1000, lineH: 20, align: 'left' });
        check('a glued word wraps and places as one', G.lines.length === 1 && G.lines[0].words.length === 3 && Math.abs(G.lines[0].words[2].x - 80) < 1e-9);
        const kern = TX.layoutText(TX.parseRich('AV'), (s) => (s === 'AV' ? 17 : s.length * 10), { maxW: 1000, lineH: 20, align: 'left' });
        checkNear('kerning between neighbours is kept (prefix widths)', kern.glyphs[1].w, 7, 1e-9);
    }

    group('titles: text on a path');
    {
        const mids = [-30, -10, 10, 30], total = 80;
        const flat = TX.placeOnPath(mids, total, { type: 'arc', bend: 0 });
        check('bend 0 is a straight line', flat.every((q, i) => q.y === 0 && q.x === mids[i] && q.angle === 0));
        const up = TX.placeOnPath(mids, total, { type: 'arc', bend: 0.5 });
        const R = total / (0.5 * Math.PI);
        check('every glyph on the arc is R from its centre', up.every((q) => Math.abs(Math.hypot(q.x, q.y - R) - R) < 1e-9));
        checkNear('arc: equal advances turn by equal angles', up[2].angle - up[1].angle, 20 / R, 1e-9);
        check('arc up: the ends hang below the middle (a rainbow)', up[0].y > 0 && up[3].y > 0 && Math.abs(up[0].y - up[3].y) < 1e-9);
        checkNear('arc: the run spans |bend| x 180 degrees', (TX.placeOnPath([-40, 40], 80, { type: 'arc', bend: 0.5 })[1].angle - TX.placeOnPath([-40, 40], 80, { type: 'arc', bend: 0.5 })[0].angle), Math.PI / 2, 1e-9);
        const down = TX.placeOnPath(mids, total, { type: 'arc', bend: -0.5 });
        check('arc down: the ends rise (a smile) and lean the other way', down[0].y < 0 && down[3].angle < 0);
        const circ = TX.placeOnPath(mids, total, { type: 'circle', radius: 100, start: 0 });
        check('circle: every glyph is on the radius', circ.every((q) => Math.abs(Math.hypot(q.x, q.y) - 100) < 1e-9));
        checkNear('circle: centred on the start angle (top)', (circ[1].angle + circ[2].angle) / 2, 0, 1e-12);
        const c90 = TX.placeOnPath([0], 10, { type: 'circle', radius: 100, start: 90 });
        check('circle: start 90 degrees is the right side', Math.abs(c90[0].x - 100) < 1e-9 && Math.abs(c90[0].y) < 1e-9);
        const wave = TX.placeOnPath([0, 100], 200, { type: 'wave', amp: 20, wavelength: 400, phase: 0 });
        checkNear('wave: y follows -A sin', wave[1].y, -20, 1e-9);
        checkNear('wave: glyph turned along the slope', wave[0].angle, Math.atan(-20 * 2 * Math.PI / 400), 1e-12);
    }

    group('titles: animators (stagger and order)');
    {
        const a = { type: 'fade', stagger: 0.1, duration: 0.4, order: 'forward', ease: 'linear' };
        checkNear('unit 0 starts at 0', TX.unitProgress(0, 5, 0.2, a), 0.5, 1e-9);
        checkNear('unit 3 starts 3 staggers later', TX.unitProgress(3, 5, 0.3, a), 0, 1e-9);
        checkNear('unit 3 half-way 0.2 s after its start', TX.unitProgress(3, 5, 0.5, a), 0.5, 1e-9);
        checkNear('animation length = (n-1) x stagger + duration', TX.animatorTotal(5, a), 0.8, 1e-12);
        check('every unit has arrived at the end', [0, 1, 2, 3, 4].every((i) => TX.unitProgress(i, 5, 0.8, a) === 1));
        const ranks = (order, n) => Array.from({ length: n }, (_, i) => TX.unitRank(i, n, order, 7));
        check('reverse order: last unit first', ranks('backward', 4).join() === '3,2,1,0');
        check('centre order (odd): the middle first', ranks('center', 5).join() === '2,1,0,1,2');
        check('centre order (even): the middle pair first', ranks('center', 4).join() === '1,0,0,1');
        const r = ranks('random', 12);
        check('random order is a permutation', [...r].sort((x, y) => x - y).join() === Array.from({ length: 12 }, (_, i) => i).join(), r.join());
        check('random order is the same every time (seeded)', ranks('random', 12).join() === r.join());
        const tw = { type: 'typewriter', stagger: 0.05, duration: 0.3 };
        check('typewriter: a letter appears whole at its moment', TX.unitProgress(2, 4, 0.0999, tw) === 0 && TX.unitProgress(2, 4, 0.1, tw) === 1);
        const ex = { type: 'fade', stagger: 0.1, duration: 0.2, ease: 'linear', exit: true };
        checkNear('exit: units leave at the end, first in first out', TX.unitProgress(0, 3, 2.0 - 0.4 + 0.1, ex, 2.0), 0.5, 1e-9);
        check('exit: the last unit is still there then', TX.unitProgress(2, 3, 2.0 - 0.4 + 0.1, ex, 2.0) === 1);
        const pop = TX.unitState('pop', 0.6);
        check('pop overshoots before settling', pop.scale > 1, String(pop.scale));
        const rise = TX.unitState('rise', 0);
        check('rise starts below and transparent', rise.dy > 0 && rise.opacity === 0);
        check('arrived units are at rest', ['fade', 'rise', 'drop', 'pop', 'bounce', 'blurIn', 'slide', 'spin'].every((k) => { const s = TX.unitState(k, 1); return Math.abs(s.dx) < 1e-9 && Math.abs(s.dy) < 1e-9 && Math.abs(s.scale - 1) < 1e-9 && Math.abs(s.rot) < 1e-9 && s.opacity === 1 && s.blur === 0; }));
        const w0 = TX.unitState('wave', 1, 0.3, 0, { period: 1.2, stagger: 0.08 }), w1 = TX.unitState('wave', 1, 0.3, 1, { period: 1.2, stagger: 0.08 });
        check('wave: neighbours are out of phase', Math.abs(w0.dy - w1.dy) > 0.01);
        const f1 = TX.animatorFrame({ type: 'rise', unit: 'char', stagger: 0.05, duration: 0.4 }, 'abc', 0.1, 3);
        const fd = TX.animatorFrame({ type: 'rise', unit: 'char', stagger: 0.05, duration: 0.4 }, 'abc', 1.0, 3);
        check('animator frame carries the moment while moving', !!f1 && f1.t === 0.1 && !f1.done);
        check('animator frame is constant once done (raster cache stays)', fd.done === true && fd.t === undefined && JSON.stringify(fd) === JSON.stringify(TX.animatorFrame({ type: 'rise', unit: 'char', stagger: 0.05, duration: 0.4 }, 'abc', 2.0, 3)));
        check('no animator: nothing in the plan', TX.animatorFrame({ type: 'none' }, 'abc', 0.1, 3) === null);
    }

    group('titles: plan, migration, fonts');
    {
        const p = createProject();
        const t = createClip('text', { label: 'T' });
        t.text.content = 'Hello';
        t.text.animator = { ...t.text.animator, type: 'pop', unit: 'char', stagger: 0.05, duration: 0.3 };
        TL.placeClip(p, t, 0);
        const L = planFrame(p, 0.1).ops.find((o) => o.layer && o.layer.kind === 'text').layer;
        check('the plan hands the raster the animator moment', L.raster.anim && L.raster.anim.type === 'pop' && Math.abs(L.raster.anim.t - 0.1) < 1e-9);
        const L2 = planFrame(p, 2).ops.find((o) => o.layer && o.layer.kind === 'text').layer;
        check('after the animation the raster spec stops changing', L2.raster.anim.done === true);
        // a project written before v1.8
        const old = createProject();
        const o = createClip('text');
        o.text = { content: 'Old', font: 'Inter', weight: 800, size: 84, uppercase: true, curve: 0.4, stroke: { color: '#000', width: 4 } };
        old.clips.push(o); o.trackId = old.tracks[0].id;
        migrate(old);
        check('migration adds the v1.8 title fields', o.text.animator && o.text.path && o.text.accent && Array.isArray(o.text.strokes));
        check('migration keeps what was there', o.text.content === 'Old' && o.text.uppercase === true && o.text.curve === 0.4 && o.text.stroke.width === 4);
        check('defaults: no animator, no path', defaultText().animator.type === 'none' && defaultText().path.type === 'none');
        const cap = createClip('countdown');
        p.clips.push(cap);
        const faces = TX.usedFonts(p);
        check('the export loads each face the titles use', faces.some((f) => f.family === 'Inter' && f.weight === 800) && faces.some((f) => f.weight === 900));
        check('the catalogue has every category', ['Sans', 'Display', 'Serif', 'Script', 'Mono', 'System'].every((c) => FONTS.some((f) => f.cat === c)));
        check('font names are unique', new Set(FONTS.map((f) => f.name)).size === FONTS.length);
        const u = googleFontsUrl(fontDef('Inter'));
        check('Google Fonts URL lists every weight and italic', u.includes('family=Inter:ital,wght@0,400;') && u.includes('1,900'), u);
        check('single-weight family: a bare URL', googleFontsUrl(fontDef('Anton')) === 'https://fonts.googleapis.com/css2?family=Anton&display=block');
        check('a preview URL downloads only the name\'s glyphs', googleFontsUrl(fontDef('Bebas Neue'), 'Bebas Neue').endsWith('&text=Bebas%20Neue'));
        check('weights snap to ones the family has', nearestWeight(fontDef('Oswald'), 900) === 700 && nearestWeight(fontDef('Anton'), 800) === 400);
    }

    group('titles: styles and templates');
    {
        const bad = Object.entries(TEXT_PRESETS).filter(([, P]) => !fontDef(P.text.font) || (P.text.animator && !TX.TEXT_ANIMATORS[P.text.animator.type]));
        check('every style uses a catalogue font and a real animator', !bad.length, bad.map(([k]) => k).join());
        const weightOk = Object.entries(TEXT_PRESETS).filter(([, P]) => P.text.weight && !fontDef(P.text.font).w.includes(P.text.weight));
        check('every style asks for a weight its font has', !weightOk.length, weightOk.map(([k]) => k).join());
        let t = { ...defaultText(), content: 'Keep me', size: 120 };
        t = applyTextStyle(t, 'sticker');
        check('sticker style: layered outlines', t.strokes.length === 1 && t.stroke.width === 10 && t.font === 'Bungee');
        t = applyTextStyle(t, 'classic');
        check('the next style clears what the last one added', t.strokes.length === 0 && t.animator.type === 'none' && t.font === 'Inter');
        check('content and size survive a style change', t.content === 'Keep me' && t.size === 120);
        const h = applyTextStyle(defaultText(), 'hook');
        check('style objects merge over the defaults', h.accent.mode === 'color' && h.animator.unit === 'word' && h.animator.order === 'forward' && h.stroke.color === '#000000');
        check('applying a style never touches the preset itself', applyTextStyle(h, 'sticker') && TEXT_PRESETS.sticker.text.strokes.length === 1);
        const p = createProject();
        const made = placeTextTemplate(p, 'boldHook', 0);
        check('bold hook template: animated by word', made.length === 1 && made[0].text.animator.type === 'pop' && made[0].text.animator.unit === 'word');
        check('every template references a style that exists', Object.values(TEXT_TEMPLATES).every((T) => T.items.every((it) => !it.preset || TEXT_PRESETS[it.preset])));
        check('shape list includes polygon and ellipse', !!SHAPES.polygon && !!SHAPES.circle);
        const s = createClip('shape');
        check('shapes start without a shadow, with a polygon side count', s.shape.shadow.opacity === 0 && s.shape.sides === 6);
    }
}
