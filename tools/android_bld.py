"""Gebouwen voor de Android-app, zoals js/world.js ze bouwt: gevels met textuur (baksteen, pleister,
winkelpui, voordeur), echte daken uit LiDAR (r = [type, nokhoogte, richting]), zadeldaken, kerktorens.

build(d, rnd_seed) -> lijst cellen {org, c, s: {soort: (pos, nrm, uv, col)}}; soort 0..7 =
brick, brick2, plaster, plaster2, stone, shop, house, roof.
"""
import math, colorsys, random
import numpy as np
import mapbox_earcut as earcut

BRICK, BRICK2, PLASTER, PLASTER2, STONE, SHOP, HOUSE, ROOF = range(8)
hexc = lambda h: [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255]
BRICK_COLS = [hexc(h) for h in (0xb4644a, 0xa85a42, 0xc07454, 0x9a5340, 0xb87a5c, 0x8f4e3c)]
PLASTER_COLS = [hexc(h) for h in (0xefe9dc, 0xe4dccb, 0xd9d3c6, 0xf3efe6, 0xcfc6b3)]
ROOF_COLS = [hexc(h) for h in (0x5b3a30, 0x3f4247, 0x6b3b2d, 0x34373c)]
STONE_COL, SLATE = hexc(0xd8d0c0), hexc(0x39424a)
CS = 300.0


class Buf:
    def __init__(self):
        self.p, self.n, self.uv, self.c = [], [], [], []

    def tri(self, a, b, c, ta, tb, tc, ca, cb=None, cc=None, n=None):
        a, b, c = np.asarray(a, float), np.asarray(b, float), np.asarray(c, float)
        if n is None:
            n = np.cross(b - a, c - a); ln = np.linalg.norm(n)
            if ln < 1e-9: return
            n = n / ln
        self.p += [a, b, c]; self.n += [n, n, n]; self.uv += [ta, tb, tc]; self.c += [ca, cb or ca, cc or ca]

    def quad(self, a, b, c, e, ta, tb, tc, te, ca, cb, cc, ce, n):
        self.tri(a, b, c, ta, tb, tc, ca, cb, cc, n); self.tri(a, c, e, ta, tc, te, ca, cc, ce, n)


def _gable_box(p, A, fill):
    best = None
    for i in range(len(p)):
        a, e = p[i], p[(i + 1) % len(p)]; L = math.hypot(e[0] - a[0], e[1] - a[1])
        if L < 1: continue
        u = ((e[0] - a[0]) / L, (e[1] - a[1]) / L); v = (-u[1], u[0])
        du = [(q[0] - a[0]) * u[0] + (q[1] - a[1]) * u[1] for q in p]; dv = [(q[0] - a[0]) * v[0] + (q[1] - a[1]) * v[1] for q in p]
        ar = (max(du) - min(du)) * (max(dv) - min(dv))
        if best is None or ar < best[0]: best = (ar, a, u, v, min(du), max(du), min(dv), max(dv))
    if best is None or A / best[0] < fill: return None
    _, a, u, v, u0, u1, v0, v1 = best; lu, lv = u1 - u0, v1 - v0
    if lv > lu:
        u, v = v, (-u[0], -u[1]); u0, u1, v0, v1 = v0, v1, -u1, -u0; lu, lv = lv, lu
    vm, um = (v0 + v1) / 2, (u0 + u1) / 2
    return (a[0] + u[0] * um + v[0] * vm, a[1] + u[1] * um + v[1] * vm), u, v, lu, lv


def _roof_planes(p, r, top):
    a = r[2] * math.pi / 180; dx, dz = math.cos(a), math.sin(a); nx, nz = -dz, dx; rh, t = r[1], r[0]
    us = [q[0] * dx + q[1] * dz for q in p]; vs = [q[0] * nx + q[1] * nz for q in p]
    cu, cv = (min(us) + max(us)) / 2, (min(vs) + max(vs)) / 2
    Lu, Lv = max(.5, (max(us) - min(us)) / 2), max(.5, (max(vs) - min(vs)) / 2)
    pl = lambda k0, ku, kv: (top + k0 - ku * cu - kv * cv, ku * dx + kv * nx, ku * dz + kv * nz)
    P = [pl(rh / 2, 0, -rh / (2 * Lv))] if t == 3 else [pl(rh, 0, -rh / Lv), pl(rh, 0, rh / Lv)]
    if t == 2: P += [pl(rh * Lu / Lv, -rh / Lv, 0), pl(rh * Lu / Lv, rh / Lv, 0)]
    return P, dx, dz, nx, nz


def _plane_y(P, x, z):
    return min(q[0] + q[1] * x + q[2] * z for q in P)


def _clip_half(poly, g):
    out = []
    for i in range(len(poly)):
        a, e = poly[i], poly[(i + 1) % len(poly)]
        ga = g[0] + g[1] * a[0] + g[2] * a[1]; ge = g[0] + g[1] * e[0] + g[2] * e[1]
        if ga <= 0: out.append(a)
        if (ga < 0 < ge) or (ga > 0 > ge):
            t = ga / (ga - ge); out.append((a[0] + (e[0] - a[0]) * t, a[1] + (e[1] - a[1]) * t))
    return out


def _roof_breaks(P, a, e):
    ts = [0.0, 1.0]
    for i in range(len(P)):
        for j in range(i + 1, len(P)):
            f = lambda q: (P[i][0] - P[j][0]) + (P[i][1] - P[j][1]) * q[0] + (P[i][2] - P[j][2]) * q[1]
            fa, fe = f(a), f(e)
            if (fa < 0) != (fe < 0) and abs(fa - fe) > 1e-6: ts.append(fa / (fa - fe))
    return sorted(ts)


def _triangulate(poly):
    if len(poly) < 3: return []
    try:
        return earcut.triangulate_float64(np.asarray(poly, float), np.array([len(poly)], np.uint32)).reshape(-1, 3).tolist()
    except Exception:
        return []


def _roof_color(rc, big, rnd):
    if rc:
        r, g, b = [int(rc[i:i + 2], 16) / 255 for i in (0, 2, 4)]
        h, l, s = colorsys.rgb_to_hls(r, g, b)
        return list(colorsys.hls_to_rgb(h, min(.58, max(.2, l * 1.25 + .04)), min(1, s * 1.1)))
    return hexc(0x3d4a52) if big else ROOF_COLS[int(rnd.random() * 4)]


def _tower(B, R, x, z, y0, ytop, ts, sph, ang, sides=4, col=STONE_COL, spc=SLATE):
    ca, sa, hs = math.cos(ang), math.sin(ang), ts / 2
    cn = [(x + a * ca - b * sa, z + a * sa + b * ca) for a, b in ((-hs, -hs), (hs, -hs), (hs, hs), (-hs, hs))]
    # buitenwaartse normaal: cn loopt tegen de klok in (x,z) of met de klok mee; test met het midden
    for i in range(4):
        a, e = cn[i], cn[(i + 1) % 4]; L = math.hypot(e[0] - a[0], e[1] - a[1])
        n = np.array([(e[1] - a[1]) / L, 0, -(e[0] - a[0]) / L])
        if (a[0] + e[0]) / 2 * 0 + n[0] * ((a[0] + e[0]) / 2 - x) + n[2] * ((a[1] + e[1]) / 2 - z) < 0: n = -n
        uL = max(1, round(ts / 3.2)); v1 = (ytop - y0) / 3.1
        c0 = [k * .8 for k in col]
        B.quad((a[0], y0, a[1]), (e[0], y0, e[1]), (e[0], ytop, e[1]), (a[0], ytop, a[1]), (0, 0), (uL, 0), (uL, v1), (0, v1), c0, c0, col, col, n)
    rr = hs * 1.08; q = rr * math.sqrt(2) if sides == 4 else rr; apex = (x, ytop + sph, z)
    for i in range(sides):
        t0 = ang + math.pi / sides + i / sides * math.pi * 2; t1 = t0 + math.pi * 2 / sides
        p0 = (x + math.cos(t0) * q, ytop - .2, z + math.sin(t0) * q); p1 = (x + math.cos(t1) * q, ytop - .2, z + math.sin(t1) * q)
        n = np.cross(np.subtract(p1, p0), np.subtract(apex, p0)); n = n / (np.linalg.norm(n) + 1e-9)
        if n[1] < 0: n = -n
        R.tri(p0, p1, apex, (0, 0), (ts / sides / 2, 0), (ts / sides / 4, sph / 2), spc, n=n)


def _pip(x, z, p):
    ins = False; j = len(p) - 1
    for i in range(len(p)):
        if (p[i][1] > z) != (p[j][1] > z) and x < (p[j][0] - p[i][0]) * (z - p[i][1]) / (p[j][1] - p[i][1] + 1e-12) + p[i][0]: ins = not ins
        j = i
    return ins


def build(d, ground=None, seed=7):
    """ground(x, z) -> terreinhoogte (optioneel, om de voet onder het terrein te laten zakken)."""
    rnd = random.Random(seed)
    cells = {}

    def cell(x, z):
        k = (math.floor(x / CS), math.floor(z / CS))
        if k not in cells: cells[k] = [Buf() for _ in range(8)]
        return cells[k]

    sint_truiden = not d.get('o') and not d.get('towers')
    alp = d.get('biome') in ('berg', 'alpen')
    for b in d['buildings']:
        p = [tuple(q) for q in b['p']]
        if len(p) > 3 and abs(p[0][0] - p[-1][0]) < 1e-6 and abs(p[0][1] - p[-1][1]) < 1e-6: p = p[:-1]
        if len(p) < 3: continue
        area = sum((p[j][0] + p[i][0]) * (p[j][1] - p[i][1]) for i, j in ((i, i - 1) for i in range(len(p)))) / 2
        A = abs(area)
        if A < 6: continue
        c = b.get('c') or ''
        big = any(k in c for k in ('church', 'cathedral', 'chapel'))
        church = ('church' in c or 'cathedral' in c) and A > 180 and not b.get('g')
        h = b.get('h') or (20 if big else 3 if (c in ('garage', 'shed') or A < 25) else 5.5 + rnd.random() * 5 + (3 if A > 400 else 0))
        if church: h = max(h, min(16, 9 + A / 250))
        y = b['y']
        base = y - 1.5
        if ground:
            base = min(base, min(ground(q[0], q[1]) for q in p) - .4)
        top = y + h
        ch = cell(p[0][0], p[0][1]); roof = ch[ROOF]
        real = _roof_planes(p, b['r'], top) if b.get('r') and not church else None
        use_brick = (not big) and (not alp) and rnd.random() < .62
        centre = math.hypot(p[0][0], p[0][1]) < 450 and sint_truiden
        W = STONE if big else (BRICK if rnd.random() < .55 else BRICK2) if use_brick else (PLASTER if centre and rnd.random() < .75 else PLASTER2)
        wc = (BRICK_COLS if use_brick else PLASTER_COLS)[int(rnd.random() * 6) % (6 if use_brick else 5)]
        if big: wc = [.92, .9, .86]
        cx = sum(q[0] for q in p) / len(p); cz = sum(q[1] for q in p) / len(p)
        gfH = 3.2 if h > 4.5 and not big and A > 30 else 0
        shop = gfH and math.hypot(cx, cz) < 420 and sint_truiden and A > 45 and rnd.random() < .8
        GF, gf_rep = (SHOP, 12.8) if shop else (HOUSE, 6.4)
        Wb, GFb = ch[W], ch[GF]

        def wall(B, a, e, y0, y1, u1, v0, v1, col, n):
            ao = .78 if y0 < y else 1.0
            cb = [k * ao for k in col]
            B.quad((a[0], y0, a[1]), (e[0], y0, e[1]), (e[0], y1, e[1]), (a[0], y1, a[1]), (0, v0), (u1, v0), (u1, v1), (0, v1), cb, cb, col, col, n)

        for i in range(len(p)):
            a, e = p[i], p[(i + 1) % len(p)]; L = math.hypot(e[0] - a[0], e[1] - a[1])
            if L < .05: continue
            n = np.array([(e[1] - a[1]) / L, 0.0, -(e[0] - a[0]) / L])
            mx, mz = (a[0] + e[0]) / 2, (a[1] + e[1]) / 2
            if _pip(mx + n[0] * .05, mz + n[2] * .05, p): n = -n
            sh = .9 + rnd.random() * .1; col = [k * sh for k in wc]
            uL = max(1, round(L / 3.2))
            if gfH and L > 2.5:
                gc = [.92 + rnd.random() * .08] * 3 if shop else col
                k = 4 if shop else 2
                wall(GFb, a, e, base, y + gfH, max(1, round(L / gf_rep * k)) / k, (base - y) / gfH, 1, gc, n)
                wall(Wb, a, e, y + gfH, top, uL, 0, (top - y - gfH) / 3.1, col, n)
            else:
                wall(Wb, a, e, base, top, uL, (base - y) / 3.1, (top - y) / 3.1, col, n)
            if real:
                P = real[0]; ts = _roof_breaks(P, a, e); v0 = (top - y - gfH) / 3.1
                for k in range(len(ts) - 1):
                    t0, t1 = ts[k], ts[k + 1]
                    if t1 - t0 < 1e-4: continue
                    pa = (a[0] + (e[0] - a[0]) * t0, a[1] + (e[1] - a[1]) * t0); pe = (a[0] + (e[0] - a[0]) * t1, a[1] + (e[1] - a[1]) * t1)
                    ya, ye = _plane_y(P, *pa), _plane_y(P, *pe)
                    if ya < top + .03 and ye < top + .03: continue
                    ya, ye = max(top, ya), max(top, ye)
                    Wb.quad((pa[0], top, pa[1]), (pe[0], top, pe[1]), (pe[0], ye, pe[1]), (pa[0], ya, pa[1]),
                            (uL * t0, v0), (uL * t1, v0), (uL * t1, v0 + (ye - top) / 3.1), (uL * t0, v0 + (ya - top) / 3.1), col, col, col, col, n)
        rc = _roof_color(b.get('rc'), big, rnd)
        minR = min(math.hypot(q[0] - cx, q[1] - cz) for q in p)
        pitched = church or (not b.get('h') and A < 450 and h > 4 and len(p) <= 12)
        obb = _gable_box(p, A, .5 if church else .82) if pitched else None
        if real:
            P, dx, dz, nx, nz = real
            for k in range(len(P)):
                reg = list(p)
                for j in range(len(P)):
                    if j != k and len(reg) > 2:
                        reg = _clip_half(reg, (P[k][0] - P[j][0], P[k][1] - P[j][1], P[k][2] - P[j][2]))
                if len(reg) < 3: continue
                Pk = P[k]; sl = math.hypot(1, math.hypot(Pk[1], Pk[2]))
                nrm = np.array([-Pk[1], 1.0, -Pk[2]]); nrm /= np.linalg.norm(nrm)
                pts = [(q[0], Pk[0] + Pk[1] * q[0] + Pk[2] * q[1] + .02, q[1]) for q in reg]
                uvs = [((q[0] * dx + q[1] * dz) / 2, (q[0] * nx + q[1] * nz) * sl / 2) for q in reg]
                for t in _triangulate(reg):
                    roof.tri(pts[t[0]], pts[t[1]], pts[t[2]], uvs[t[0]], uvs[t[1]], uvs[t[2]], rc, n=nrm)
        elif obb:
            o, u, v, lu, lv = obb; row = lv < 8.5 and lu / lv > 1.5
            ra, rb, la, lb = (v, u, lv, lu) if row else (u, v, lu, lv)
            ov = .35; rh = min(11 if church else 5.5, max(1.8, lb / 2 * (.75 if row else .9)))
            Pp = lambda s1, s2, yy: (o[0] + ra[0] * (s1 - la / 2) + rb[0] * s2, yy, o[1] + ra[1] * (s1 - la / 2) + rb[1] * s2)
            c1, c2, c3, c4 = Pp(-ov, -lb / 2 - ov, top - .25), Pp(la + ov, -lb / 2 - ov, top - .25), Pp(la + ov, lb / 2 + ov, top - .25), Pp(-ov, lb / 2 + ov, top - .25)
            r1, r2 = Pp(-ov, 0, top + rh), Pp(la + ov, 0, top + rh)
            sl = math.hypot(lb / 2, rh) / 2
            for q1, q2, q3, q4 in ((c1, c2, r2, r1), (c3, c4, r1, r2)):
                nn = np.cross(np.subtract(q2, q1), np.subtract(q4, q1)); nn /= np.linalg.norm(nn) + 1e-9
                if nn[1] < 0: nn = -nn
                roof.quad(q1, q2, q3, q4, (0, 0), (la / 2, 0), (la / 2, sl), (0, sl), rc, rc, rc, rc, nn)
            for s1, sgn in ((0, -1), (la, 1)):
                q1, q2, q3 = Pp(s1, -lb / 2, top), Pp(s1, lb / 2, top), Pp(s1, 0, top + rh - .2)
                nn = np.array([ra[0] * sgn, 0.0, ra[1] * sgn])
                Wb.tri(q1, q2, q3, (0, 0), (lb / 3.2, 0), (lb / 6.4, .5), wc, n=nn)
            if church:
                ts = min(9, max(5, lb * .42)); west = Pp(0, 0, 0)[0] < Pp(la, 0, 0)[0]
                s1 = ts / 2 if west else la - ts / 2; cc = Pp(s1, 0, 0)
                _tower(ch[STONE], roof, cc[0], cc[2], base, y + h + rh + 6 + min(18, A / 120), ts, ts * 2.4, math.atan2(ra[1], ra[0]), 8)
        elif pitched:
            rh = min(5, max(1.5, minR * .8)); apex = (cx, top + rh, cz)
            for i in range(len(p)):
                a, e = p[i], p[(i + 1) % len(p)]
                A_, E_ = (a[0], top, a[1]), (e[0], top, e[1])
                nn = np.cross(np.subtract(E_, A_), np.subtract(apex, A_)); nn /= np.linalg.norm(nn) + 1e-9
                if nn[1] < 0: nn = -nn
                roof.tri(A_, E_, apex, (a[0] / 2, a[1] / 2 + 1), (e[0] / 2, e[1] / 2 + 1), (cx / 2, cz / 2), rc, n=nn)
        else:
            fc = rc if b.get('rc') else hexc(0x6d6a66)
            pts = [(q[0], top, q[1]) for q in p]
            for t in _triangulate(p):
                roof.tri(pts[t[0]], pts[t[1]], pts[t[2]], (p[t[0]][0] / 2, p[t[0]][1] / 2), (p[t[1]][0] / 2, p[t[1]][1] / 2), (p[t[2]][0] / 2, p[t[2]][1] / 2), fc, n=(0, 1, 0))
        if sint_truiden and c == 'public' and math.hypot(cx + 39, cz - 122) < 25:
            _tower(ch[STONE], roof, cx, cz, base, y + 30, 8, 12, math.atan2(p[1][1] - p[0][1], p[1][0] - p[0][0]), 8, hexc(0xc9b8a0))
    for t in d.get('towers') or []:
        ch = cell(t[0], t[1])
        col = hexc(int(t[8], 16)) if len(t) > 8 and t[8] else STONE_COL
        _tower(ch[STONE], ch[ROOF], t[0], t[1], t[2] - 1.5, t[2] + t[3], t[4], t[5], t[6], t[7], col)
    out = []
    for k, bufs in cells.items():
        allp = [q for B in bufs for q in B.p]
        if not allp: continue
        P = np.array(allp, np.float32); org = P.mean(0)
        s = {}
        for i, B in enumerate(bufs):
            if not B.p: continue
            s[i] = (np.array(B.p, np.float32) - org, np.array(B.n, np.float32), np.array(B.uv, np.float32), np.concatenate([np.array(B.c, np.float32), np.ones((len(B.c), 1), np.float32)], 1))
        out.append(dict(org=org, c=P.mean(0), s=s))
    return out
