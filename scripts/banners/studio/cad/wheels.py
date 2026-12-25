"""Wheels and hubs, mm. The axle is z; the visible, outer side faces +z; z = 0 is the rim's centre plane.
truck   22.5 x 8.25 forged aluminium disc wheel, hub piloted: 10 studs on 285.75, 220 bore, 165 outset
        (two of them back to back put the tires 330 mm apart, as Gear3D has them)
aircraft  22 in main wheel for the 52x21.0R22: two halves, tie bolts, vents, bolted hub cap"""
import math, sys, time
import cadquery as cq
from pack import lathe, rounded, soften, ring, save

OUT = sys.argv[1]; t0 = time.time(); parts = {}
polar = lambda r, a: (r * math.cos(math.radians(a)), r * math.sin(math.radians(a)))
cyl = lambda r, h, z=0, x=0, y=0: cq.Workplane("XY", origin=(x, y, z)).circle(r).extrude(h)


def hexnut(af, h, z, washer=None, stud=None, sh=0):
    n = cq.Workplane("XY", origin=(0, 0, z)).polygon(6, af / math.cos(math.pi / 6)).extrude(h).intersect(lathe([(0, z), (af * .72, z), (af * .72, z + h - af * .13), (af * .44, z + h), (0, z + h)]))
    if washer: n = n.union(lathe([(0, z - .1), (washer / 2, z - .1), (washer / 2, z + 3.5, 1.5), (af * .55, z + 6), (0, z + 6)]))
    if stud: n = n.union(cyl(stud / 2, sh, z + h - 1).faces(">Z").chamfer(stud * .1))
    return n


# --- truck disc wheel: a rim and a bell-shaped disc turned as one section -------------------------------
B = -165.0
sec = [(293, -119, 3), (298.5, -114, 4), (298.5, -107, 3), (287, -104.8, 5), (285.6, -103, 1), (277.8, -74, 6), (262, -58, 9), (262, 22, 12), (277.8, 72, 8), (285.6, 103, 1), (287, 104.8, 5), (298.5, 107, 3), (298.5, 114, 4), (293, 119, 3),
       (284, 114, 5), (274, 104, 8), (266, 70, 14), (251, 24, 12), (251, -38, 14), (243, -84, 26), (196, B + 26, 34), (174, B + 23, 8), (112, B + 23, 2), (110, B + 21, 1), (110, B, 0), (180, B, 10), (216, B + 14, 40), (258, -92, 24), (272, -100, 8), (284, -114, 5)]
wheel = lathe(sec)
def sector(solid, n, hole, holes, radii):
    """One n-th of a wheel with its lightening hole at the middle; the hole's own edges are rounded."""
    a = 180 / n; R = 700
    wedge = cq.Workplane("XY", origin=(0, 0, -400)).polyline([(0, 0), (R, -R * math.tan(math.radians(a))), (R, R * math.tan(math.radians(a)))]).close().extrude(800)
    cx, rx, ry = hole
    w = solid.intersect(wedge).cut(cq.Workplane("XY", origin=(cx, 0, -400)).ellipse(rx, ry).extrude(800))
    for h in holes: w = w.cut(h)
    on = lambda p: abs(((p.x - cx) / rx) ** 2 + (p.y / ry) ** 2 - 1) < .02
    def edges(q): return [e for e in q.edges().vals() if all(on(e.positionAt(t)) for t in (0, .3, .7, 1)) and max(e.positionAt(t).z for t in (0, .5, 1)) - min(e.positionAt(t).z for t in (0, .5, 1)) < 60 and (e.positionAt(0) - e.positionAt(1)).toTuple()[:2] != (0, 0) and e.geomType() != "LINE"]
    print("  hole edges", len(edges(w))); return soften(w, edges, *radii)
wheel = sector(wheel, 10, (217, 24, 31), [cyl(13.5, 80, B - 20, *polar(142.875, a)) for a in (-18, 18)], (4, 3, 2, 1))
parts["truck-wheel"] = ("aluminium", wheel, .12, .1, (10, 18))
parts["valve"] = ("steel", cyl(4, 52, 0).rotate((0, 0, 0), (0, 1, 0), 18).translate((238, 22, -86)).rotate((0, 0, 0), (0, 0, 1), 0))
F = B + 23                                                                     # nut face of the outer disc
nuts = hexnut(33, 26, F, 47, 22, 13); parts["lug-nuts"] = ("chrome", nuts.translate((142.875, 0, 0)), .1, .2, (10, 0))
# the same nuts for a steer axle, where the wheel is turned round and the disc faces out
parts["lug-nuts-steer"] = ("chrome", hexnut(33, 26, -B, 47, 22, 13).translate((142.875, 0, 0)), .1, .2, (10, 0))

# drive hub: piloted barrel through the bore, axle-shaft flange with its studs
drive = lathe([(0, F - 60), (109, F - 60), (109, F + 6, 3), (104, F + 10, 2), (104, F + 74, 5), (112, F + 78, 2), (112, F + 88, 3), (0, F + 88)])
drive = (drive.cut(ring(cq.Workplane("XY", origin=(112, 0, F + 14)).circle(13).extrude(56), 8, 22.5)))
shaft = lathe([(0, F + 88), (106, F + 88), (106, F + 101, 3), (66, F + 103, 14), (50, F + 118, 9), (0, F + 118)])
parts["drive-hub"] = ("castiron", drive); parts["drive-shaft"] = ("steel", shaft)
parts["drive-studs"] = ("zinc", hexnut(24, 15, F + 101, 32, 16, 9).translate((88, 0, 0)), .1, .2, (8, 22.5))
# trailer hub: barrel and an oil-bath cap with its window
parts["trailer-hub"] = ("castiron", lathe([(0, F - 60), (109, F - 60), (109, F + 6, 3), (96, F + 12, 6), (90, F + 48, 6), (0, F + 48)]))
cap = lathe([(0, F + 48), (90, F + 48), (90, F + 56, 3), (72, F + 60, 6), (66, F + 92, 9), (44, F + 95, 2), (44, F + 90, 1), (0, F + 90)])
parts["trailer-cap"] = ("aluminium", cap); parts["trailer-window"] = ("oil", lathe([(12, F + 90), (43, F + 90), (43, F + 94, 1), (12, F + 94, 1)])); parts["trailer-plug"] = ("rubber", lathe([(0, F + 90), (12, F + 90), (12, F + 98, 3), (0, F + 98)]))
parts["trailer-bolts"] = ("zinc", hexnut(13, 7, F + 56, 17, 8, 3).translate((81, 0, 0)), .1, .2, (6, 30))
# steer hub: chrome top-hat cover over the bore
G = -B
parts["steer-cap"] = ("chrome", lathe([(0, G - 60), (109, G - 60), (109, G + 5, 3), (101, G + 10, 5), (95, G + 62, 14), (60, G + 74, 16), (0, G + 76)]))
# brake drum behind the wheel
drum = lathe([(205, B + 24, 6), (214, B + 6, 5), (216, B - 190, 4), (206, B - 194, 2), (206, B - 8, 6), (108, B - 2, 2), (108, B + 4, 2), (180, B + 1, 8)])
parts["drum"] = ("drum", drum)
print("truck", round(time.time() - t0, 1)); t0 = time.time()

# --- aircraft main wheel ------------------------------------------------------------------------------
E = 209.6                                                                      # half the width between flanges
out = lathe([(279.4, 40), (279.4, E - 34, 6), (283, E - 4, 8), (300, E + 2, 14), (318, E + 6, 5), (324, E + 13, 7), (320, E + 25, 6), (303, E + 24, 14), (281, E + 14, 12), (264, E - 18, 24), (259, 96, 26), (238, 62, 24), (208, 57, 10), (180, 62, 10),
             (142, 76, 16), (131, 104, 9), (108, 107, 5), (100, 104, 2), (100, 40)])
boss = lathe([(0, 40), (237, 40), (237, 66, 3), (0, 66)])
for a in (-8.1818, 8.1818): out = out.union(cyl(17, 14, 55, *polar(216, a)).intersect(boss))
out = sector(out, 11, (161, 19, 27), [], (4, 3, 2, 1))
parts["aero-wheel"] = ("aeropaint", out, .12, .1, (11, 0))
parts["aero-ties"] = ("cadmium", hexnut(22, 15, 66, 31, 14, 9).translate((216, 0, 0)), .1, .2, (22, 8.1818))
parts["aero-inner"] = ("aeropaint", lathe([(279.4, 40), (279.4, -E + 34, 6), (283, -E + 4, 8), (300, -E - 2, 14), (318, -E - 6, 5), (324, -E - 13, 7), (320, -E - 25, 6), (303, -E - 24, 14), (281, -E - 14, 12), (264, -E + 18, 24), (259, 0, 6), (259, 40)]))
parts["aero-brake"] = ("carbon", lathe([(120, 10), (250, 10), (250, 22), (120, 22)]).union(lathe([(120, -30), (244, -30), (244, 2), (120, 2)])))
parts["aero-cap"] = ("aerocap", lathe([(0, 100), (122, 100), (122, 111, 3), (106, 114, 5), (98, 134, 12), (56, 143, 8), (52, 152, 5), (0, 154)]))
parts["aero-capbolts"] = ("cadmium", hexnut(13, 7, 111, 18, 7, 3).translate((114, 0, 0)), .1, .2, (12, 15))
parts["aero-capring"] = ("cadmium", hexnut(9, 5, 150, None).translate((40, 0, 0)), .1, .2, (6, 0))
parts["aero-valve"] = ("cadmium", cyl(8, 26, 60, 186).union(cyl(5.5, 34, 60, 186)), .1, .2, (1, 16.36))
parts["aero-plugs"] = ("steel", hexnut(17, 12, 60, 22).translate((187, 0, 0)), .1, .2, (4, 0))
print("aircraft", round(time.time() - t0, 1)); t0 = time.time()
save(OUT + "/wheels", parts); print(round(time.time() - t0, 1), "s mesh")
