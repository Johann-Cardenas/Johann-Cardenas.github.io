"""A long-nose American tractor with a 53 ft van trailer, mm. Gear3D's Class 9 vehicle (fhwa-c09-3S2)
fixes the axles: 0, 5 486, 6 797, 16 200 and 17 511 mm behind the steer axle, 22 750 mm overall.
x runs rearwards from the steer axle, y to the side, z up from the ground. An authored design, no
maker's model; parts marked "both" are mirrored onto the other side when they are loaded."""
import math, sys, time
import numpy as np
import cadquery as cq
from scipy.interpolate import CubicSpline
from pack import rounded, soften, save

OUT = sys.argv[1]; parts = {}; T0 = time.time()


def put(name, mat, wp, *o): parts[name] = (mat, wp, *(o or (1.0,))); print(f"{time.time() - T0:6.1f}  {name}")
def side(pts, y0, y1): return rounded(pts, "XZ", (0, y1, 0)).extrude(y1 - y0)            # profile in (x, z), from y0 to y1
def front(pts, x0, x1): return rounded(pts, "YZ", (x0, 0, 0)).extrude(x1 - x0)           # profile in (y, z)
def plan(pts, z0, z1): return rounded(pts, "XY", (0, 0, z0)).extrude(z1 - z0)            # profile in (x, y)
def box(x0, x1, y0, y1, z0, z1, *r):
    b = cq.Workplane("XY", origin=((x0 + x1) / 2, (y0 + y1) / 2, z0)).rect(x1 - x0, y1 - y0).extrude(z1 - z0); return soften(b, "|X or |Y or |Z", *r) if r else b
def rod(a, b, r):
    v = cq.Vector(*b) - cq.Vector(*a); return cq.Workplane(obj=cq.Solid.makeCylinder(r, v.Length, cq.Vector(*a), v))
def tube(pts, r):
    out = None
    for a, b in zip(pts, pts[1:]): out = rod(a, b, r) if out is None else out.union(rod(a, b, r))
    for p in pts[1:-1]: out = out.union(cq.Workplane(obj=cq.Solid.makeSphere(r, cq.Vector(*p), angleDegrees1=-90)))
    return out
def turned(pts, at, axis=(0, 0, 1)):
    """A lathe part: points (r, along[, radius]) about an axis through `at`."""
    s = rounded(pts, "XZ").revolve(360, (0, 0, 0), (0, 1, 0)).val(); a = cq.Vector(*axis).normalized(); z = cq.Vector(0, 0, 1); ang = math.degrees(math.acos(max(-1, min(1, a.z)))); n = z.cross(a)
    if n.Length > 1e-9: s = s.rotate(cq.Vector(), n, ang)
    elif a.z < 0: s = s.rotate(cq.Vector(), cq.Vector(1, 0, 0), 180)
    return cq.Workplane(obj=s.translate(cq.Vector(*at)))
def many(shapes):
    o = shapes[0]
    for s in shapes[1:]: o = o.add(s)
    return o
def grow(pts, d): 
    from math import hypot
    n = len(pts); area = sum(pts[i][0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * pts[i][1] for i in range(n)); s = 1 if area > 0 else -1; out = []
    for i in range(n):
        a, b, c = pts[i - 1], pts[i], pts[(i + 1) % n]; u = (b[0] - a[0], b[1] - a[1]); v = (c[0] - b[0], c[1] - b[1]); lu, lv = hypot(*u), hypot(*v); n1 = (u[1] / lu * s, -u[0] / lu * s); n2 = (v[1] / lv * s, -v[0] / lv * s); k = 1 + n1[0] * n2[0] + n1[1] * n2[1]
        out.append((b[0] + (n1[0] + n2[0]) * d / k, b[1] + (n1[1] + n2[1]) * d / k, max(0, (b[2] if len(b) > 2 else 0) + d * .8)))
    return out


# ---- hood, grille, lamps, bumper --------------------------------------------------------------------
def station(x, hw, zb, zt, r, crown):
    c = r * (1 - math.sqrt(.5)); w = cq.Workplane("YZ", origin=(x, 0, 0)).moveTo(-hw, zb).lineTo(-hw, zt - r).threePointArc((-hw + c, zt - c), (-hw + r, zt)).threePointArc((0, zt + crown), (hw - r, zt)).threePointArc((hw - c, zt - c), (hw, zt - r)).lineTo(hw, zb).close(); return w.wires().val()
def hoodish(d=0, x0=-800, x1=1200):
    w = [station(-800, 545 + d, 900, 1905 + d, 105, 14), station(150, 640 + d, 900, 2000 + d, 115, 22), station(1200, 790 + d, 900, 2085 + d, 125, 30)]
    return cq.Workplane(obj=cq.Solid.makeLoft(w, False)).intersect(box(x0, x1, -1500, 1500, 0, 4000))
hood = hoodish()
seam = hoodish(6).cut(hoodish(-7)).intersect(box(1120, 1126, -1500, 1500, 0, 4000)); hood = hood.cut(seam)
put("hood", "paint", hood)
put("hood-trim", "chrome", hoodish(5, -806, -770).cut(hoodish(-30, -830, -700)))
vents = many([box(420 + i * 62, 446 + i * 62, 560, 800, 1420, 1690, 8) for i in range(6)])
put("hood-vents", "chrome", vents.intersect(hoodish(7).cut(hoodish(-8))), 1.0, "both")
put("hood-vent-dark", "black", many([box(429 + i * 62, 446 + i * 62, 560, 800, 1430, 1680) for i in range(6)]).intersect(hoodish(8).cut(hoodish(-8))), 1.0, "both")
put("hood-rail", "chrome", box(-760, 1110, 560, 830, 1312, 1334).intersect(hoodish(8).cut(hoodish(-4))), 1.0, "both")

G = [(-560, 930, 60), (560, 930, 60), (560, 1935, 105), (-560, 1935, 105)]
put("grille-shell", "chrome", soften(front(G, -872, -796).cut(front([(-478, 1000, 34), (478, 1000, 34), (478, 1846, 60), (-478, 1846, 60)], -900, -780)), "<X", 22, 14, 8))
put("grille-back", "black", front([(-480, 1000), (480, 1000), (480, 1850), (-480, 1850)], -812, -800))
bars = [box(-862, -826, y - 9, y + 9, 1004, 1842, 7) for y in [-432 + 48 * i for i in range(19)] if abs(y) > 5]
put("grille-bars", "chrome", many(bars)); put("grille-post", "chrome", box(-880, -826, -17, 17, 1002, 1844, 10).union(box(-874, -826, -474, 474, 1405, 1429, 8)))

def bumper(n=221, m=33):
    """A bowed section carried along a plan curve: rolled in at the top and bottom, wrapped at the ends."""
    k = np.array([(-700, -1206), (-850, -1204), (-925, -1168), (-972, -1040), (-1000, -640), (-1010, 0), (-1000, 640), (-972, 1040), (-925, 1168), (-850, 1204), (-700, 1206)], float)
    d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(k, axis=0), axis=1))]; c = CubicSpline(d, k); u = np.linspace(0, d[-1], n); C, t = c(u), c(u, 1); t /= np.linalg.norm(t, axis=1)[:, None]; O = np.c_[-t[:, 1], t[:, 0]]
    if O[n // 2, 0] > 0: O = -O
    a = np.linspace(-1, 1, m); q = np.abs(a) ** 5; z = 620 + 226 * a; b = 34 * (1 - a * a) - 26 * q; db = (-68 * a - 130 * np.sign(a) * a ** 4) / 226
    P = np.stack([np.repeat((C[:, None, 0] + O[:, None, 0] * b)[..., None], 1, 2)[..., 0], C[:, None, 1] + O[:, None, 1] * b, np.broadcast_to(z, (n, m))], -1).reshape(-1, 3)
    N = np.stack([np.broadcast_to(O[:, None, 0], (n, m)), np.broadcast_to(O[:, None, 1], (n, m)), np.broadcast_to(-db, (n, m))], -1).reshape(-1, 3); N /= np.linalg.norm(N, axis=1)[:, None]
    g = np.arange(n * m).reshape(n, m); A, B, D, E = [v.ravel() for v in (g[:-1, :-1], g[1:, :-1], g[:-1, 1:], g[1:, 1:])]; I = np.concatenate([np.c_[A, B, D], np.c_[B, E, D]])
    f = np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]]); bad = np.einsum("ij,ij->i", f, N[I[:, 0]]) < 0; I[bad] = I[bad][:, ::-1]; return P, N, I
put("bumper", "chrome2", bumper())
put("tow-pins", "black", many([turned([(0, 0), (44, 0, 4), (44, 5, 2), (0, 5)], (-1044, y, 560), (-1, 0, 0)) for y in (-300, 300)]), .5)
put("tow-rings", "chrome", many([turned([(43, 0), (54, 0, 2), (54, 9, 4), (43, 9, 3)], (-1044, y, 560), (-1, 0, 0)) for y in (-300, 300)]), .5)
put("fog-bezel", "chrome", many([turned([(66, 0), (76, 0, 3), (76, 26, 6), (60, 26, 3), (60, 14), (66, 14)], (-1022, y, 640), (-1, 0, 0)) for y in (640, 830)]), .6, "both")
put("fog-lens", "lens", many([turned([(0, 0), (62, 0), (60, 16, 8), (0, 22)], (-1022, y, 640), (-1, 0, 0)) for y in (640, 830)]), .6, "both")
put("plate", "white", box(-1052, -1040, -155, 155, 545, 700, 3))

# headlamp pods: two lamps side by side in a chrome shell on a post
pod = soften(box(-905, -640, 640, 1050, 1130, 1345).cut(box(-960, -880, 662, 1028, 1152, 1323)), "|X", 46, 30, 16); pod = soften(pod, ">X", 60, 40, 20)
put("lamp-pod", "chrome", pod, .8, "both"); put("lamp-post", "chrome", box(-790, -730, 800, 880, 860, 1140, 10), 1.0, "both")
put("lamp-back", "reflector", box(-884, -876, 664, 1026, 1154, 1321), 1.0, "both")
put("lamp-ring", "chrome", many([turned([(62, 0), (82, 0, 2), (82, 20, 5), (72, 20, 2)], (-886, y, 1238), (-1, 0, 0)) for y in (752, 938)]), .5, "both")
put("lamp-lens", "lens", many([turned([(0, 0), (74, 0), (72, 12, 8), (0, 24)], (-886, y, 1238), (-1, 0, 0)) for y in (752, 938)]), .5, "both")
put("lamp-bulb", "white", many([turned([(0, 0), (17, 0), (17, 7, 3), (0, 9)], (-908, y, 1238), (-1, 0, 0)) for y in (752, 938)]), .4, "both")
put("lamp-turn", "amber", box(-800, -700, 1044, 1062, 1200, 1276, 6), 1.0, "both")

# ---- front fenders ----------------------------------------------------------------------------------
def fender(y0=560, y1=1220, R=125, n=260):
    """Crown curve swept across the wheel with a rolled outer edge; the side runs down to the arch."""
    k = np.array([(-650, 655), (-676, 790), (-648, 950), (-548, 1108), (-300, 1262), (60, 1302), (420, 1212), (760, 990), (1010, 830), (1190, 765), (1345, 748)], float)
    d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(k, axis=0), axis=1))]; c = CubicSpline(d, k); u = np.linspace(0, d[-1], n); C, t = c(u), c(u, 1); t /= np.linalg.norm(t, axis=1)[:, None]; N2 = np.c_[-t[:, 1], t[:, 0]]
    w = np.minimum(1, u / d[7]); th = np.radians(170 - 158 * w ** 1.05); E = np.c_[640 * np.cos(th), 505 + 640 * np.sin(th)]                # lower edge: the wheel arch, then the running board
    tail = u > d[7]; f = (u[tail] - d[7]) / (d[-1] - d[7]); E[tail] = np.c_[E[~tail][-1][0] + (1345 - E[~tail][-1][0]) * f, E[~tail][-1][1] + (640 - E[~tail][-1][1]) * f]
    r = np.minimum(R, .62 * np.linalg.norm(C - E, axis=1)); rows = []
    for y in np.linspace(y0, y1 - R, 5): rows.append((C, np.full(n, y), N2, np.zeros(n)))
    for a in np.linspace(0, np.pi / 2, 14)[1:]: rows.append((C - N2 * (r * (1 - np.cos(a)))[:, None], y1 - R + R * np.sin(a) * np.ones(n), N2 * np.cos(a), np.sin(a) * np.ones(n)))
    D = rows[-1][0]
    for a in (0, .5, 1): rows.append((D + (E - D) * a, np.full(n, float(y1)), N2 * 0, np.ones(n)))
    for a in (0, 1): rows.append((E, y1 - 26. * a * np.ones(n), -N2, np.zeros(n)))
    P = np.concatenate([np.c_[p[:, 0], y, p[:, 1]] for p, y, _, _ in rows]); N = np.concatenate([np.c_[q[:, 0], y, q[:, 1]] for _, _, q, y in rows]); N /= np.linalg.norm(N, axis=1)[:, None]
    I = []
    for a in range(len(rows) - 1):
        for b in range(n - 1): q = a * n + b; I += [(q, q + 1, q + n), (q + 1, q + n + 1, q + n)]
    I = np.array(I); fn = np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]]); bad = np.einsum("ij,ij->i", fn, N[I].mean(1)) < 0; I[bad] = I[bad][:, ::-1]; return P, N, I
put("fender", "paint2", fender(), 1.0, "both")
lip = cq.Workplane("XZ", origin=(0, 1222, 0)).center(0, 505).circle(652).circle(636).extrude(26).intersect(box(-640, 640, 1100, 1300, 640, 1300)); put("fender-lip", "chrome", lip, .8, "both")
put("fender-well", "black", side([(-600, 700), (-420, 1080, 200), (0, 1190, 300), (420, 1080, 200), (640, 700)], 560, 640), 2.0, "both")

# ---- cab and sleeper --------------------------------------------------------------------------------
CAB = side([(1190, 1040, 20), (1190, 2070, 60), (1262, 2098, 30), (1590, 2700, 90), (1800, 2800, 200), (2720, 2830, 60), (2720, 1040, 20)], -1300, 1300)
cabx = CAB.intersect(front([(-1035, 1040, 20), (1035, 1040, 20), (1035, 2080, 420), (962, 2835, 150), (-962, 2835, 150), (-1035, 2080, 420)], 0, 4000))
SLP = side([(2760, 1040, 30), (2760, 2790, 90), (3040, 3015, 420), (4470, 3050, 90), (4470, 1040, 30)], -1300, 1300)
slpx = SLP.intersect(front([(-1215, 1040, 24), (1215, 1040, 24), (1215, 2360, 900), (1150, 3060, 150), (-1150, 3060, 150), (-1215, 2360, 900)], 0, 5000))
def edges_by(axis, lo, hi):
    def f(w): return [e for e in w.edges().vals() if lo <= getattr(e.Center(), axis) <= hi and e.Length() > 300]
    f.__name__ = f"edges {axis} {lo}..{hi}"; return f
slpx = soften(slpx, ">X", 70, 50, 30, 15)

def shift(s, v): return s.translate(v)
def window(body, prism, seal, v, name, both=True, deep=16):
    """Cuts a recessed pane into a body along v (unit vector pointing into it); returns the body."""
    inn = lambda k: shift(body0, tuple(c * k for c in v)); skin = body0.cut(inn(deep)); body = body.cut(prism.intersect(skin)); o = (1.0, "both") if both else (1.0,)
    put(name, "glass", prism.intersect(inn(7).cut(inn(13))), *o); put(name + "-seal", "black", seal.cut(prism).intersect(inn(-4).cut(inn(4))), *o); return body
body0 = cabx
pane = [(26, 2168, 34), (905, 2168, 46), (838, 2640, 60), (26, 2660, 34)]
cabx = window(cabx, front(pane, 1000, 1900), front(grow(pane, 17), 1000, 1900), (1, 0, 0), "windshield"); 
cabx = cabx.cut(front([(-y, z, r) for y, z, r in pane][::-1], 1000, 1900).intersect(body0.cut(shift(body0, (16, 0, 0)))))
door = [(1500, 2150, 40), (1735, 2632, 60), (2420, 2650, 60), (2420, 2150, 40)]
cabx = window(cabx, side(door, 700, 1300), side(grow(door, 15), 700, 1300), (0, -1, 0), "door-glass")
cabx = cabx.cut(side(door, -1300, -700).intersect(body0.cut(shift(body0, (0, 16, 0)))))
line = [(1375, 1120, 60), (1375, 2130, 30), (1665, 2715, 70), (2560, 2735, 60), (2560, 1120, 60)]
for s in (1, -1):
    rng = (700, 1300) if s > 0 else (-1300, -700); cabx = cabx.cut(side(grow(line, 3.5), *rng).cut(side(grow(line, -3.5), *rng)).intersect(body0.cut(shift(body0, (0, -9 * s, 0)))))
put("cab", "paint", cabx); put("cab-boot", "black", front([(-960, 1100, 40), (960, 1100, 40), (935, 2760, 120), (-935, 2760, 120)], 2690, 2800))
body0 = slpx; win = [(3300, 2130, 50), (3300, 2520, 50), (3900, 2520, 50), (3900, 2130, 50)]
slpx = window(slpx, side(win, 900, 1300), side(grow(win, 15), 900, 1300), (0, -1, 0), "sleeper-glass"); slpx = slpx.cut(side(win, -1300, -900).intersect(body0.cut(shift(body0, (0, 16, 0)))))
hatch = [(3080, 1130, 40), (3080, 1720, 40), (4180, 1720, 40), (4180, 1130, 40)]
for s in (1, -1):
    rng = (900, 1300) if s > 0 else (-1300, -900); slpx = slpx.cut(side(grow(hatch, 3.5), *rng).cut(side(grow(hatch, -3.5), *rng)).intersect(body0.cut(shift(body0, (0, -9 * s, 0)))))
put("sleeper", "paint", slpx)
put("belt", "chrome", side([(2790, 1062), (4440, 1062), (4440, 1096), (2790, 1096)], 1214, 1222).union(side([(1230, 1062), (2700, 1062), (2700, 1096), (1230, 1096)], 1034, 1042)), 1.0, "both")
put("stripe", "silver", side([(1215, 1930), (2712, 1930), (2712, 1952), (1215, 1952)], 1030, 1037.5).union(side([(2768, 1930), (4462, 1930), (4462, 1952), (2768, 1952)], 1210, 1217.5)), 1.0, "both")
put("handles", "chrome", many([soften(box(2440, 2530, 1036, 1066, 1960, 1996), "|X", 10, 5), box(3580, 3680, 1214, 1236, 1640, 1668, 6), tube([(2640, 1040, 1250), (2640, 1092, 1290), (2640, 1092, 2350), (2640, 1010, 2400)], 13), tube([(2850, 1214, 1180), (2850, 1262, 1215), (2850, 1262, 2200), (2850, 1214, 2240)], 13)]), .8, "both")
put("hinges", "black", many([box(1350, 1392, 1030, 1052, z, z + 95, 6) for z in (1300, 1880)]), 1.0, "both")

visor = side([(1318, 2560, 6), (1560, 2742, 30), (1700, 2790, 20), (1700, 2797), (1556, 2752, 34), (1306, 2566, 4)], -985, 985); visor = visor.intersect(plan([(1290, -900, 90), (1290, 900, 90), (1720, 985), (1720, -985)], 2000, 3000)); put("visor", "chrome", visor)
put("markers", "amber", many([turned([(0, 0), (26, 0), (24, 42, 16), (12, 62, 10), (0, 64)], (1745, y, 2800), (-.75, 0, .66)) for y in (-640, -320, 0, 320, 640)]), .5)
put("marker-base", "chrome", many([turned([(0, -16), (36, -16), (36, 0, 4), (27, 6), (0, 6)], (1745, y, 2800), (-.75, 0, .66)) for y in (-640, -320, 0, 320, 640)]), .5)
horn = [(18, 0), (24, 0), (26, 300, 200), (40, 460, 160), (92, 590, 4), (90, 596, 2), (34, 462, 160), (18, 300, 200)]
put("horns", "chrome", many([turned(horn, (2440, y, 2935), (-1, 0, .02)).union(box(2180, 2420, y - 16, y + 16, 2810, 2920, 6)).union(turned([(0, 0), (52, 0, 8), (52, 90, 20), (0, 96)], (2430, y, 2935), (1, 0, 0))) for y in (430, )]), .6, "both")

# mirrors, west-coast style: head, convex glass below, two brackets
put("mirror-arms", "chrome", many([tube([(1430, 1000, 2530), (1300, 1290, 2560), (1300, 1290, 1960), (1330, 1020, 1900)], 12), rod((1420, 1010, 2300), (1300, 1290, 2330), 9)]), .8, "both")
put("mirror-head", "chrome", soften(box(1270, 1330, 1220, 1412, 2090, 2510), "|X", 28, 16).union(turned([(0, 0), (84, 0, 6), (78, 26, 14), (0, 44)], (1326, 1312, 2000), (-1, 0, 0))), .8, "both")
put("mirror-glass", "mirror", box(1330, 1333, 1234, 1398, 2104, 2496), 1.0, "both")

# ---- air cleaners, stacks, tanks, steps --------------------------------------------------------------
put("cleaner", "chrome", many([turned([(0, 0), (150, 0, 20), (192, 40, 12), (192, 560, 6), (200, 562, 3), (200, 590, 6), (186, 640, 40), (0, 668)], (985, 1010, 1330)), turned([(192, 0), (198, 0, 3), (198, 34, 3), (192, 34)], (985, 1010, 1470)), turned([(192, 0), (198, 0, 3), (198, 34, 3), (192, 34)], (985, 1010, 1760)), rod((985, 1010, 1420), (985, 700, 1420), 74), rod((985, 1010, 1240), (985, 1010, 1340), 60)]), .8, "both")
pipe = turned([(70, 0), (77, 0), (77, 2720), (70, 2720)], (4600, 1040, 1080)); pipe = pipe.cut(cq.Workplane("XZ", origin=(0, 1300, 0)).polyline([(4400, 3570), (4400, 3900), (4800, 3900), (4800, 3800)]).close().extrude(600))
put("stack", "chrome", pipe, .6, "both"); shield = turned([(96, 0), (102, 0, 2), (102, 1250, 2), (96, 1250)], (4600, 1040, 1500)).union(turned([(76, 0), (112, 0, 5), (112, 40, 5), (76, 40)], (4600, 1040, 1470))).union(turned([(76, 0), (112, 0, 5), (112, 40, 5), (76, 40)], (4600, 1040, 2745)))
holes = many([cq.Workplane(obj=cq.Solid.makeCylinder(9, 120, cq.Vector(4600, 1040, 1600 + 115 * k), cq.Vector(math.cos(a), math.sin(a), 0))) for k in range(10) for a in [math.radians(20 + 40 * i) for i in range(9)]])
put("stack-shield", "chrome", shield.cut(holes), .6, "both"); put("stack-elbow", "steel", tube([(4600, 1040, 1100), (4600, 1000, 960), (4300, 760, 860), (3600, 560, 820)], 76), 1.0, "both")
TX0, TX1, TY, TZ, TR = 2760, 4360, 905, 760, 325
put("tank", "polished", turned([(0, 0), (TR - 90, 6, 60), (TR, 60, 50), (TR, TX1 - TX0 - 60, 50), (TR - 90, TX1 - TX0 - 6, 60), (0, TX1 - TX0)], (TX0, TY, TZ), (1, 0, 0)), .8, "both")
put("tank-straps", "steel", many([turned([(TR, 0), (TR + 7, 0, 2), (TR + 7, 52, 2), (TR, 52)], (x, TY, TZ), (1, 0, 0)) for x in (2960, 3534, 4108)]), .8, "both")
put("tank-cap", "chrome", turned([(0, 0), (52, 0), (52, 40, 8), (44, 52, 6), (0, 52)], (3200, 1080, 1010), (0, .6, .8)), .6, "both")
put("tank-steps", "tread", many([box(3040, 3480, 960, 1190, 1046, 1058, 3), box(3640, 4080, 960, 1190, 1046, 1058, 3)]), 1.0, "both")
stepb = box(1330, 2680, 640, 1200, 430, 1035, 26, 12)
for z0, z1 in ((560, 770), (805, 1005)): stepb = stepb.cut(box(1400, 2610, 1010, 1300, z0, z1, 18, 8))
put("step-box", "rail", stepb, .8, "both"); put("step-treads", "tread", many([box(1404, 2606, 1014, 1206, z, z + 10) for z in (560, 805)]), 1.0, "both"); put("step-dark", "black", many([box(1402, 2608, 1011, 1016, z0, z1) for z0, z1 in ((562, 768), (807, 1003))]), 1.0, "both")
put("deck", "tread", box(4480, 5180, -430, 430, 1012, 1024))

# ---- chassis ----------------------------------------------------------------------------------------
rail = side([(-690, 760, 10), (-690, 1000, 10), (7560, 1000, 10), (7560, 730, 10)], 345, 432).cut(box(-800, 7700, 330, 424, 742, 990)); put("rails", "black", rail, 1.0, "both")
put("cross", "black", many([box(x, x + 90, -430, 430, 780, 980) for x in (-600, 1500, 3300, 4800, 6100, 7440)] + [box(-520, 700, -300, 300, 640, 1000, 60)]))
put("axle-front", "castiron", side([(-60, 380, 10), (-60, 460, 10), (60, 460, 10), (60, 380, 10)], -860, 860).union(many([turned([(0, 0), (60, 0), (60, 220), (0, 220)], (0, s * 860, 390)) for s in (-1, 1)])))
def leaf(y): return many([cq.Workplane("XZ", origin=(0, y + 45, 0)).moveTo(-L, 610 + 9 * k).threePointArc((0, 495 + 13 * k), (L, 610 + 9 * k)).lineTo(L, 621 + 9 * k).threePointArc((0, 507 + 13 * k), (-L, 621 + 9 * k)).close().extrude(90) for k, L in enumerate((780, 660, 500))])
put("springs", "black", leaf(430), 1.0, "both")
ax = lambda x: rod((x, -900, 500), (x, 900, 500), 72).union(cq.Workplane(obj=cq.Solid.makeSphere(225, cq.Vector(x, 60, 500), angleDegrees1=-90))).union(rod((x, 60, 500), (x - 330, 60, 520), 95))
put("axles-drive", "castiron", many([ax(5486), ax(6797)])); put("driveshaft", "steel", rod((2300, 0, 760), (5160, 60, 520), 60).union(rod((5720, 60, 520), (6470, 60, 520), 55)))
bag = [(0, 0), (120, 0, 10), (120, 34, 6), (152, 74, 40), (128, 112, 14), (152, 152, 40), (122, 192, 8), (122, 215, 6), (0, 215)]
put("bags", "rubber", many([turned(bag, (x, 520, 560)) for x in (5870, 7180)]), 1.0, "both"); put("bag-arms", "black", many([side([(x - 480, 470, 20), (x - 480, 540, 20), (x + 460, 560, 20), (x + 460, 520, 20)], 460, 580) for x in (5486, 6797)]), 1.0, "both")
fifth = plan([(5700, -200, 60), (5700, 200, 60), (6050, 460, 90), (6420, 460, 60), (6420, 90, 30), (6240, 45, 45), (6240, -45, 45), (6420, -90, 30), (6420, -460, 60), (6050, -460, 90)], 1140, 1186); put("fifth-wheel", "castiron", fifth.union(box(5980, 6260, -430, -380, 1000, 1145)).union(box(5980, 6260, 380, 430, 1000, 1145)))
def halffender(x):
    r = 610; a = cq.Workplane("XZ", origin=(0, 1230, 0)).center(x, 505).circle(r).circle(r - 7).extrude(640).intersect(box(x - 700, x + 700, 500, 1300, 640, 1300)); return a
put("fenders-drive", "polished", many([halffender(5486).intersect(box(4700, 6141, 0, 1500, 0, 2000)), halffender(6797).intersect(box(6141.5, 7600, 0, 1500, 0, 2000)), box(5480, 6803, 590, 1230, 1108, 1115)]), .8, "both")
put("flaps", "rubber", box(7520, 7530, 600, 1230, 290, 960, 4), 1.0, "both"); put("flap-bar", "chrome", box(7512, 7538, 580, 1240, 960, 1000, 6).union(box(7514, 7536, 640, 1190, 300, 340, 6)), 1.0, "both")

# ---- trailer ----------------------------------------------------------------------------------------
A, Z, HW, B0, B1 = 5281, 21435, 1295, 1230, 4110
shell = plan([(A, -HW, 130), (A, HW, 130), (Z, HW, 6), (Z, -HW, 6)], B0 + 90, B1 - 60)
seams = many([box(x - 2.5, x + 2.5, -HW - 5, HW + 5, B0, B1) for x in range(A + 1219, Z, 1219)]).intersect(shell.cut(plan([(A + 5, -HW + 4, 126), (A + 5, HW - 4, 126), (Z, HW - 4, 2), (Z, -HW + 4, 2)], B0, B1)))
put("van", "van", shell.cut(seams), 2.0); put("van-roof", "van", plan([(A + 12, -HW + 12, 120), (A + 12, HW - 12, 120), (Z - 6, HW - 12), (Z - 6, -HW + 12)], B1 - 60, B1 - 4), 2.0)
hoop = lambda d, i, z0, z1: plan([(A - d, -HW - d, 130 + d), (A - d, HW + d, 130 + d), (Z + d, HW + d, 6), (Z + d, -HW - d, 6)], z0, z1).cut(plan([(A + i, -HW + i, 130 - i), (A + i, HW - i, 130 - i), (Z - i, HW - i, 2), (Z - i, -HW + i, 2)], z0 - 1, z1 + 1))
put("van-rails", "rail", many([hoop(6, 40, B0, B0 + 92), hoop(6, 40, B1 - 74, B1), hoop(9, 0, B0 + 84, B0 + 92)]), 1.2)
put("van-posts", "rail", many([plan([(A - 7, s * (HW - 150)), (A - 7, s * (HW + 7), 138), (A + 150, s * (HW + 7)), (A + 150, s * (HW - 2)), (A + 128, s * (HW - 2), 120), (A - 1, s * (HW - 150))][::s], B0 + 90, B1 - 72) for s in (1, -1)]), 1.0)
put("van-floor", "black", many([box(x, x + 45, -HW + 20, HW - 20, B0 - 95, B0 + 2) for x in range(A + 1700, Z - 100, 305)])); put("van-coupler", "black", box(A + 60, A + 1650, -HW + 30, HW - 30, B0 - 38, B0 + 2)); put("van-deck", "wood", box(A + 100, Z - 40, -HW + 20, HW - 20, B0 + 2, B0 + 12))
tape = [(x, x + 280) for x in range(A + 260, Z - 300, 1140)]
put("tape-red", "tapered", many([box(a, a + 140, HW + 6, HW + 7.6, B0 + 22, B0 + 72) for a, b in tape]), 1.0, "both"); put("tape-white", "tapewhite", many([box(a + 140, b, HW + 6, HW + 7.6, B0 + 22, B0 + 72) for a, b in tape]), 1.0, "both")
put("van-lamps", "amber", many([box(x, x + 95, HW + 4, HW + 26, z, z + 36, 8) for x, z in ((A + 170, B1 - 56), (A + 170, B0 + 28), ((A + Z) / 2, B0 + 28))] + [box(A - 26, A - 4, y - 48, y + 48, B1 - 56, B1 - 20, 8) for y in (850,)]), .8, "both")
put("van-nose", "rail", many([box(A - 14, A + 2, -330, 330, 1640, 1900, 6), box(A - 60, A - 10, -260, -160, 1720, 1800, 12), box(A - 60, A - 10, 160, 260, 1720, 1800, 12), box(A - 46, A - 10, -50, 50, 1710, 1810, 12)]))
LX = 8250
leg = lambda: many([box(LX - 62, LX + 62, 640, 764, 420, 1140), box(LX - 48, LX + 48, 654, 750, 190, 430), box(LX - 150, LX + 150, 590, 814, 150, 176, 8), box(LX - 70, LX + 70, 640, 764, 176, 200)])
put("legs", "gearleg", leg(), 1.0, "both"); put("leg-braces", "black", many([rod((LX, 702, 520), (LX + 900, 500, 1130), 26), rod((LX, 700, 860), (LX, -700, 520), 20), rod((LX, 760, 760), (LX, 1160, 760), 13)]), 1.0, "both")
put("slider", "black", many([box(15150, 18560, 420, 520, 1000, 1132), box(15150, 18560, 400, 540, 990, 1004)]), 1.0, "both")
put("axles-trailer", "castiron", many([rod((x, -900, 500), (x, 900, 500), 64) for x in (16200, 17511)]))
put("hangers", "black", many([side([(x - 560, 1000), (x - 420, 1000), (x - 470, 640, 30), (x - 560, 640, 30)], 430, 540) for x in (16200, 17511)] + [side([(x - 540, 660, 20), (x - 540, 740, 20), (x + 430, 640, 20), (x + 430, 570, 20)], 440, 530) for x in (16200, 17511)]), 1.0, "both")
put("bags-trailer", "rubber", many([turned([(r, z * 1.6, *q) for r, z, *q in bag], (x + 330, 485, 640)) for x in (16200, 17511)]), 1.0, "both")
put("flaps-trailer", "rubber", box(18330, 18340, 640, 1250, 260, 980, 4), 1.0, "both"); put("flap-trailer-bar", "black", box(18322, 18348, 420, 1260, 980, 1020, 6), 1.0, "both")
put("guard", "gearleg", many([box(Z - 110, Z - 10, -1180, 1180, 480, 580, 6), box(Z - 100, Z - 20, 420, 500, 560, B0), box(Z - 100, Z - 20, -500, -420, 560, B0)]))
print(f"{time.time() - T0:6.1f}  solids done"); save(OUT + "/truck", parts); print(f"{time.time() - T0:6.1f}  s")
