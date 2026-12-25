"""Shared CAD helpers: rounded profiles, forgiving fillets, and a compact mesh pack for the browser.
A pack is <name>.json (parts) + <name>.bin.gz: per vertex 3 x int16 position + pad, 3 x int16 normal + pad;
then the indices, 16-bit where they fit; the whole file is gzipped. Normals come from the CAD surfaces, so polished parts reflect without facets."""
import gzip, json, math
import numpy as np
import cadquery as cq
from OCP.BRep import BRep_Tool
from OCP.BRepGProp import BRepGProp_Face
from OCP.BRepMesh import BRepMesh_IncrementalMesh
from OCP.TopAbs import TopAbs_REVERSED
from OCP.TopLoc import TopLoc_Location
from OCP.gp import gp_Pnt, gp_Vec


def rounded(points, plane="XY", origin=(0, 0, 0)):
    """Closed wire through points (x, y[, radius]) with true arcs at the corners."""
    n = len(points); w = None; segs = []
    for i in range(n):
        p = points[i]; r = p[2] if len(p) > 2 else 0
        a = np.array(points[i - 1][:2], float); b = np.array(p[:2], float); c = np.array(points[(i + 1) % n][:2], float)
        u = (a - b) / np.linalg.norm(a - b); v = (c - b) / np.linalg.norm(c - b)
        ang = math.acos(max(-1, min(1, float(u @ v))))
        if r <= 0 or ang > math.pi - 1e-3: segs.append((b, None, b)); continue
        t = min(r / math.tan(ang / 2), .49 * np.linalg.norm(a - b), .49 * np.linalg.norm(c - b)); r = t * math.tan(ang / 2)
        bis = (u + v) / np.linalg.norm(u + v); o = b + bis * r / math.sin(ang / 2)
        segs.append((b + u * t, o + (b - o) / np.linalg.norm(b - o) * r, b + v * t))
    w = cq.Workplane(plane, origin=origin).moveTo(*segs[0][2])
    for s in segs[1:] + segs[:1]:
        w = w.lineTo(*s[0])
        if s[1] is not None: w = w.threePointArc(tuple(s[1]), tuple(s[2]))
    return w.close()


def lathe(points, plane="XZ"):
    """Revolves (r, z[, radius]) about the z axis."""
    return rounded(points, plane).revolve(360, (0, 0, 0), (0, 1, 0))


def soften(wp, sel, *radii):
    """Fillets the selected edges with the first radius that works; one edge at a time as a last resort."""
    for r in radii:
        try:
            q = wp.edges(sel).fillet(r) if isinstance(sel, str) else wp.newObject(sel(wp)).fillet(r)
            if q.val().isValid(): return q
        except Exception as e: err = e
    print("   fillet skipped", sel if isinstance(sel, str) else (sel.__name__, len(sel(wp))), radii); return wp


def ring(shape, n, start=0.0):
    out = None
    for i in range(n):
        s = shape.rotate((0, 0, 0), (0, 0, 1), start + 360 * i / n); out = s if out is None else out.add(s)
    return cq.Workplane(obj=cq.Compound.makeCompound([v for v in out.vals()])) if out else None


def mesh(shape, lin=.25, ang=.2):
    """Triangles of a shape, solid by solid: a revolve can come back inside out, and its volume tells."""
    out = [_mesh(s, lin, ang) for s in (shape.Solids() or [shape])]; base = 0; I = []
    for P, _, t in out: I.append(t + base); base += len(P)
    return np.concatenate([o[0] for o in out]), np.concatenate([o[1] for o in out]), np.concatenate(I)


def _mesh(shape, lin, ang):
    BRepMesh_IncrementalMesh(shape.wrapped, lin, False, ang, True)
    P, N, I, base = [], [], [], 0
    for f in shape.Faces():
        loc = TopLoc_Location(); tr = BRep_Tool.Triangulation_s(f.wrapped, loc)
        if tr is None: continue
        T = loc.Transformation(); prop = BRepGProp_Face(f.wrapped); rev = f.wrapped.Orientation() == TopAbs_REVERSED; n = tr.NbNodes(); pn = gp_Pnt(); vn = gp_Vec()
        pts = np.empty((n, 3)); nor = np.empty((n, 3))
        for i in range(1, n + 1):
            p = tr.Node(i).Transformed(T); pts[i - 1] = (p.X(), p.Y(), p.Z()); uv = tr.UVNode(i); prop.Normal(uv.X(), uv.Y(), pn, vn); nor[i - 1] = (vn.X(), vn.Y(), vn.Z())
        t = np.array([tr.Triangle(k).Get() for k in range(1, tr.NbTriangles() + 1)], dtype=np.int64) - 1
        if rev: t = t[:, ::-1]
        fn = np.cross(pts[t[:, 1]] - pts[t[:, 0]], pts[t[:, 2]] - pts[t[:, 0]]); l = np.linalg.norm(nor, axis=1)
        acc = np.zeros_like(pts); [np.add.at(acc, t[:, k], fn) for k in range(3)]
        bad = l < 1e-9; nor[bad] = acc[bad]; nor /= np.maximum(np.linalg.norm(nor, axis=1), 1e-12)[:, None]
        if np.sum(nor * acc) < 0: nor = -nor
        P.append(pts); N.append(nor); I.append(t + base); base += n
    P, N, I = np.concatenate(P), np.concatenate(N), np.concatenate(I); q = P - P.mean(0)
    if np.sum(q[I[:, 0]] * np.cross(q[I[:, 1]], q[I[:, 2]])) < 0: I, N = I[:, ::-1], -N
    return P, N, I


def save(path, parts):
    """parts: {name: (material, Workplane/Shape | (P, N, I), lin tolerance)}"""
    head, blob, tot = {}, bytearray(), 0
    for name, (mat, obj, *o) in parts.items():
        rep = None; both = "both" in o; o = [v for v in o if v != "both"]
        if o and isinstance(o[-1], tuple): rep = o.pop()
        if isinstance(obj, tuple): P, N, I = obj
        else:
            sh = cq.Compound.makeCompound([s for s in obj.vals()]) if isinstance(obj, cq.Workplane) else obj
            P, N, I = mesh(sh, *(o or [.25]))
        lo, hi = P.min(0), P.max(0); c = (lo + hi) / 2; s = float(max((hi - lo) / 2)) or 1
        q = np.zeros((len(P), 8), np.int16); q[:, :3] = np.round((P - c) / s * 32767); q[:, 4:7] = np.round(N * 2047) * 16                 # 12 bits a side: finer than a mirror shows, and it compresses
        head[name] = {"m": mat, "c": [round(float(v), 4) for v in c], "s": round(s, 5), "v": len(P), "i": int(I.size), "at": len(blob), **({"ring": rep} if rep else {}), **({"both": 1} if both else {})}
        blob += q.tobytes() + I.astype(np.uint16 if len(P) < 65536 else np.uint32).tobytes(); blob += bytes(-len(blob) % 4); tot += len(I)
    data = gzip.compress(bytes(blob), 9, mtime=0); open(path + ".bin.gz", "wb").write(data); json.dump(head, open(path + ".json", "w"), separators=(",", ":"))
    print(path.split("/")[-1], len(parts), "parts", tot, "triangles", len(data) // 1024, "KB")
