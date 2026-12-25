"""The name in the home hero, "Johann", as a finite element model.

    python scripts/banners/hero-name.py path/to/MonaSans-125-700.ttf

Each letter outline is meshed and solved as plane stress (linear triangles),
standing on its base and pressed from the top. Colour is the von Mises stress,
scaled per letter. The "o" is a mapped ring of quads squeezed between its top
and bottom, close to an indirect tension test.

Writes images/hero-name/model.svg (every letter, solved) and solid.svg (the
white letters, all but the "o"). The page stacks them; layout.css and
hero-xray.js open the solid one. Both share one viewBox: if it changes, update
the aspect-ratio of .hero-name in layout.css (printed at the end).

Font: Mona Sans, width 125, weight 700 (SIL OFL), as a static TTF:
https://fonts.googleapis.com/css2?family=Mona+Sans:wdth,wght@125,700 fetched
without a browser user agent links to one. Needs numpy, scipy, shapely, fonttools.
"""
import sys
from pathlib import Path

import numpy as np
import scipy.sparse as sp
import scipy.sparse.linalg as spl
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from scipy.spatial import Delaunay
from shapely import contains_xy
from shapely.geometry import Polygon

WORD, RING = 'Johann', 'o'
TRACK = -0.03            # em
SIZE = 0.045             # element size, em
RING_MESH = (48, 5)      # elements around, elements through the thickness
BANDS = 18
RAMP = [(0, '#3f5bd8'), (.25, '#2f8fd6'), (.5, '#1fb8b0'), (.74, '#6cebd0'), (.88, '#f7e7a1'), (1, '#ffa552')]
GRID = '#0f1a33'


def contours(font, glyph, n=16):
    pen = DecomposingRecordingPen(font.getGlyphSet())
    font.getGlyphSet()[glyph].draw(pen)
    out, cur = [], []
    ts = np.linspace(0, 1, n + 1)[1:, None]
    for op, a in pen.value:
        a = [np.array(p, float) for p in a if p is not None]
        if op == 'moveTo':
            cur = [a[0]]
        elif op == 'lineTo':
            cur.append(a[0])
        elif op == 'qCurveTo':
            for i in range(len(a) - 1):
                p0, c = cur[-1], a[i]
                e = a[-1] if i == len(a) - 2 else (a[i] + a[i + 1]) / 2
                cur += list((1 - ts) ** 2 * p0 + 2 * ts * (1 - ts) * c + ts ** 2 * e)
        elif op == 'curveTo':
            p0 = cur[-1]
            cur += list((1 - ts) ** 3 * p0 + 3 * ts * (1 - ts) ** 2 * a[0] + 3 * ts ** 2 * (1 - ts) * a[1] + ts ** 3 * a[2])
        else:
            out.append(np.array(cur))
    return out


def polygon(cs):
    shape = None
    for c in sorted((Polygon(c).buffer(0) for c in cs), key=lambda p: -p.area):
        shape = c if shape is None else shape.symmetric_difference(c)
    return shape


def seed_edge(ring, h):
    """Even spacing along a boundary, corners kept."""
    p = np.array(ring.coords)[:-1]
    n = len(p)
    d1, d2 = p - np.roll(p, 1, 0), np.roll(p, -1, 0) - p
    turn = np.angle(np.exp(1j * (np.arctan2(d2[:, 1], d2[:, 0]) - np.arctan2(d1[:, 1], d1[:, 0]))))
    k = np.where(np.abs(turn) > .5)[0]
    k = k if len(k) else np.array([0])
    out = []
    for a, b in zip(k, np.append(k[1:], k[0] + n)):
        s = p[np.arange(a, b + 1) % n]
        run = np.r_[0, np.cumsum(np.hypot(*np.diff(s, axis=0).T))]
        t = np.linspace(0, run[-1], max(1, round(run[-1] / h)) + 1)[:-1]
        out.append(np.c_[np.interp(t, run, s[:, 0]), np.interp(t, run, s[:, 1])])
    return np.vstack(out)


def free_mesh(shape, h, rng):
    """Triangles: seeded boundary, hexagonal interior, Laplacian smoothing."""
    edge = np.vstack([seed_edge(r, h) for q in getattr(shape, 'geoms', [shape]) for r in (q.exterior, *q.interiors)])
    x0, y0, x1, y1 = shape.bounds
    g = np.array([(x + (j % 2) * h / 2, y) for j, y in enumerate(np.arange(y0, y1, h * .866)) for x in np.arange(x0, x1, h)])
    g = g + rng.normal(0, h * .07, g.shape)
    inner = shape.buffer(-h * .55)
    p = np.vstack([edge, g[contains_xy(inner, g[:, 0], g[:, 1])]])
    for step in range(25):
        t = Delaunay(p).simplices
        c = p[t].mean(1)
        t = t[contains_xy(shape, c[:, 0], c[:, 1])]
        if step < 24:
            a = sp.coo_matrix((np.ones(6 * len(t)), (t[:, [0, 1, 2, 1, 2, 0]].ravel(), t[:, [1, 2, 0, 0, 1, 2]].ravel())), shape=(len(p),) * 2).tocsr()
            a.data[:] = 1
            near = (a @ p) / np.maximum(np.asarray(a.sum(1)).ravel(), 1)[:, None]
            p[len(edge):] += .6 * (near - p)[len(edge):]
    v = p[t]
    d1, d2 = v[:, 1] - v[:, 0], v[:, 2] - v[:, 0]
    area = np.abs(d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]) / 2
    return p, t[area > h * h * .02]


def ring_mesh(cs, around, through):
    """Mapped quads between the outer and inner outline."""
    outer, inner = sorted(cs, key=lambda c: -Polygon(c).area)[:2]
    centre = np.array(Polygon(outer).centroid.coords[0])

    def radius(c, th):
        d = c - centre
        ang = np.mod(np.arctan2(d[:, 1], d[:, 0]), 2 * np.pi)
        o = np.argsort(ang)
        return np.interp(th, ang[o], np.hypot(*d[o].T), period=2 * np.pi)

    fine = np.pi / 2 + np.linspace(0, 2 * np.pi, 2001)
    r = (radius(outer, np.mod(fine, 2 * np.pi)) + radius(inner, np.mod(fine, 2 * np.pi))) / 2
    mid = np.c_[r * np.cos(fine), r * np.sin(fine)]
    run = np.r_[0, np.cumsum(np.hypot(*np.diff(mid, axis=0).T))]
    th = np.interp(np.arange(around) / around * run[-1], run, fine)
    ro, ri = radius(outer, np.mod(th, 2 * np.pi)), radius(inner, np.mod(th, 2 * np.pi))
    p = np.vstack([centre + (ri + (ro - ri) * k / through)[:, None] * np.c_[np.cos(th), np.sin(th)] for k in range(through + 1)])
    q = np.array([(k * around + i, k * around + (i + 1) % around, (k + 1) * around + (i + 1) % around, (k + 1) * around + i)
                  for k in range(through) for i in range(around)])
    return p, q


def solve(p, t, nu=.35):
    """von Mises stress at the nodes: base held, top pressed down."""
    x, y = p[t][..., 0], p[t][..., 1]
    b = np.stack([y[:, 1] - y[:, 2], y[:, 2] - y[:, 0], y[:, 0] - y[:, 1]], 1)
    c = np.stack([x[:, 2] - x[:, 1], x[:, 0] - x[:, 2], x[:, 1] - x[:, 0]], 1)
    a2 = b[:, 0] * c[:, 1] - b[:, 1] * c[:, 0]
    B = np.zeros((len(t), 3, 6))
    B[:, 0, 0::2] = B[:, 2, 1::2] = b
    B[:, 1, 1::2] = B[:, 2, 0::2] = c
    B /= a2[:, None, None]
    D = np.array([[1, nu, 0], [nu, 1, 0], [0, 0, (1 - nu) / 2]]) / (1 - nu ** 2)
    k = np.einsum('eji,jk,ekl->eil', B, D, B) * np.abs(a2)[:, None, None] / 2
    dof = np.stack([2 * t, 2 * t + 1], 2).reshape(len(t), 6)
    K = sp.coo_matrix((k.ravel(), (np.repeat(dof, 6, 1).ravel(), np.tile(dof, 6).ravel())), shape=(2 * len(p),) * 2).tocsc()
    lo, hi = p[:, 1].min(), p[:, 1].max()
    top, base = p[:, 1] > hi - .03 * (hi - lo), p[:, 1] < lo + .03 * (hi - lo)
    held = top | base
    held[np.setdiff1d(np.arange(len(p)), t)] = True
    u = np.zeros(2 * len(p))
    u[2 * np.where(top)[0] + 1] = -1
    fixed = np.r_[2 * np.where(held)[0], 2 * np.where(held)[0] + 1]
    free = np.setdiff1d(np.arange(2 * len(p)), fixed)
    u[free] = spl.spsolve(K[free][:, free], -(K @ u)[free])
    s = np.einsum('jk,ekl,el->ej', D, B, u[dof])
    vm = np.sqrt(s[:, 0] ** 2 - s[:, 0] * s[:, 1] + s[:, 1] ** 2 + 3 * s[:, 2] ** 2)
    w, node, total = np.abs(a2), np.zeros(len(p)), np.zeros(len(p))
    for i in range(3):
        np.add.at(node, t[:, i], vm * w)
        np.add.at(total, t[:, i], w)
    return node / np.maximum(total, 1e-9)


def colour(v):
    for (a, p), (b, q) in zip(RAMP, RAMP[1:]):
        if v <= b:
            f = (v - a) / (b - a)
            return '#' + ''.join('%02x' % round(int(p[i:i + 2], 16) * (1 - f) + int(q[i:i + 2], 16) * f) for i in (1, 3, 5))


def main(ttf, out):
    font = TTFont(ttf)
    em, cmap, glyphs = font['head'].unitsPerEm, font.getBestCmap(), font.getGlyphSet()
    scale, x, rng = 1000 / em, 0, np.random.default_rng(4)
    fills, edges, solid, box, count = {}, [], [], [], 0
    for ch in WORD:
        g = cmap[ord(ch)]
        cs = contours(font, g)
        if ch in RING:
            p, cells = ring_mesh(cs, *RING_MESH)
            tris = np.vstack([cells[:, [0, 1, 2]], cells[:, [0, 2, 3]], cells[:, [0, 1, 3]], cells[:, [1, 2, 3]]])
        else:
            p, cells = free_mesh(polygon(cs), SIZE * em, rng)
            tris = cells
            pen = SVGPathPen(glyphs, ntos=lambda v: str(round(v)))
            glyphs[g].draw(TransformPen(pen, (scale, 0, 0, -scale, x * scale, 0)))
            solid.append(pen.getCommands())
        s = solve(p, tris)[cells].mean(1)
        s = np.clip(s / np.percentile(s, 98), 0, .9999)
        q = np.round(np.c_[(p[:, 0] + x) * scale, -p[:, 1] * scale]).astype(int)
        box.append(q)
        count += len(cells)
        for cell, v in zip(cells, s):
            pts = q[cell]
            fills.setdefault(int(v * BANDS), []).append('M%d %dL' % tuple(pts[0]) + ' '.join('%d %d' % tuple(a) for a in pts[1:]) + 'z')
        n = cells.shape[1]
        for a, b in sorted({tuple(sorted((int(c[i]), int(c[(i + 1) % n])))) for c in cells for i in range(n)}):
            edges.append('M%d %dL%d %d' % (*q[a], *q[b]))
        x += font['hmtx'][g][0] + TRACK * em
    box = np.vstack(box)
    (x0, y0), (x1, y1) = box.min(0), box.max(0)
    w, h = x1 - x0, y1 - y0
    head = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{x0} {y0} {w} {h}">'
    model = head + ''.join(f'<path fill="{colour((k + .5) / BANDS)}" d="{"".join(d)}"/>' for k, d in sorted(fills.items()))
    model += f'<path fill="none" stroke="{GRID}" stroke-width="6" d="{"".join(edges)}"/></svg>\n'
    out.mkdir(parents=True, exist_ok=True)
    (out / 'model.svg').write_text(model, encoding='utf-8', newline='\n')
    (out / 'solid.svg').write_text(head + f'<path fill="#fff" d="{"".join(solid)}"/></svg>\n', encoding='utf-8', newline='\n')
    print(f'{count} elements, aspect-ratio {w} / {h}, model.svg {len(model) // 1024} KB')


if __name__ == '__main__':
    main(sys.argv[1], Path(__file__).resolve().parents[2] / 'images' / 'hero-name')
