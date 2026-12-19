# Echte gebouwen voor de Vlaamse werelden:
#  - grondplannen uit het GRB (Gebouw aan de grond, Digitaal Vlaanderen)
#  - goothoogte, nokhoogte, daktype en nokrichting gefit op de DHMV II LiDAR (DSM - DTM, 1 m)
#  - dakkleur uit de luchtfoto (OMZ, zoom 17)
# Gebruik: python3 tools/grb.py sinttruiden.json st_vrij.json ...   (cache in /tmp/grb)
import json, math, os, sys, io, time, urllib.request
import numpy as np, tifffile
from pyproj import Transformer
from shapely.geometry import Polygon
from shapely import contains_xy
from PIL import Image

C = '/tmp/grb'; os.makedirs(C, exist_ok=True)
T = 500  # tegelgrootte in m (Lambert 72)
toL = Transformer.from_crs(4326, 31370, always_xy=True)
toG = Transformer.from_crs(31370, 4326, always_xy=True)

def get(url, path, tries=4):
    if os.path.exists(path): return path
    for k in range(tries):
        try:
            with urllib.request.urlopen(url, timeout=90) as r: b = r.read()
            open(path + '.part', 'wb').write(b); os.replace(path + '.part', path); return path
        except Exception as e:
            print('retry', k, url[:90], e); time.sleep(2 + 3 * k)
    raise RuntimeError(url)

def tile(tx, ty):
    X, Y = tx * T, ty * T; p = f'{C}/{tx}_{ty}'
    g = get(f'https://geo.api.vlaanderen.be/GRB/wfs?service=WFS&version=2.0.0&request=GetFeature&typeNames=GRB:GBG&outputFormat=application/json&srsName=EPSG:31370&bbox={X},{Y},{X+T},{Y+T},EPSG:31370', p + '_gbg.json')
    out = {'gbg': json.load(open(g))['features']}
    for k in ('DSM', 'DTM'):
        f = get(f'https://geo.api.vlaanderen.be/DHMV/wcs?service=WCS&version=1.0.0&request=GetCoverage&Coverage=DHMVII_{k}_1m&CRS=EPSG:31370&BBOX={X},{Y},{X+T},{Y+T}&WIDTH={T}&HEIGHT={T}&FORMAT=GeoTIFF', f'{p}_{k}.tif')
        a = tifffile.imread(f).astype(np.float32); a[(a < -100) | (a > 1000)] = np.nan; out[k] = a
    return out

tiles = {}
def T_(tx, ty):
    if (tx, ty) not in tiles: tiles[(tx, ty)] = tile(tx, ty)
    return tiles[(tx, ty)]

def ndsm(X, Y):  # Lambert-punten -> hoogte boven maaiveld (nan buiten data)
    out = np.full(len(X), np.nan, np.float32)
    tx = np.floor(X / T).astype(int); ty = np.floor(Y / T).astype(int)
    for key in set(zip(tx.tolist(), ty.tolist())):
        m = (tx == key[0]) & (ty == key[1]); t = T_(*key)
        i = np.clip((X[m] - key[0] * T).astype(int), 0, T - 1); j = np.clip((T - 1 - (Y[m] - key[1] * T)).astype(int), 0, T - 1)
        out[m] = t['DSM'][j, i] - t['DTM'][j, i]
    return out

otiles = {}
def ortho(lon, lat, z=17):  # kleur uit luchtfoto
    n = 2 ** z; fx = (lon + 180) / 360 * n; fy = (1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * n
    tx, ty = np.floor(fx).astype(int), np.floor(fy).astype(int); out = np.zeros((len(lon), 3), np.float32)
    for key in set(zip(tx.tolist(), ty.tolist())):
        if key not in otiles:
            f = get(f'https://geo.api.vlaanderen.be/OMZ/wmts/1.0.0/omzrgb24vl/default/GoogleMapsVL/{z}/{key[1]}/{key[0]}.png', f'{C}/o{z}_{key[0]}_{key[1]}.png')
            otiles[key] = np.asarray(Image.open(f).convert('RGB'), np.float32)
        m = (tx == key[0]) & (ty == key[1]); im = otiles[key]
        out[m] = im[np.clip(((fy[m] - key[1]) * 256).astype(int), 0, 255), np.clip(((fx[m] - key[0]) * 256).astype(int), 0, 255)]
    return out

def frame(p, a):  # projectie op nokrichting: zelfde berekening als world.js
    d = np.array([math.cos(a), math.sin(a)]); nn = np.array([-math.sin(a), math.cos(a)])
    u = p @ d; v = p @ nn; cu, cv = (u.min() + u.max()) / 2, (v.min() + v.max()) / 2
    return d, nn, cu, cv, (u.max() - u.min()) / 2, (v.max() - v.min()) / 2

def shapes(t, u, v, Lu, Lv):
    if t == 0: return np.zeros_like(u)
    if t == 1: return 1 - np.abs(v) / Lv
    if t == 2: return np.minimum(1 - np.abs(v) / Lv, (Lu - np.abs(u)) / Lv)
    if t == 3: return (Lv - v) / (2 * Lv)

def fit(pl, S, Z):
    """pl: grondplan (lokale xz), S: monsterpunten (lokale xz), Z: hoogte boven maaiveld. -> (e, t, rh, hoek)"""
    ok = np.isfinite(Z); S, Z = S[ok], Z[ok]
    if len(Z) < 4: return None
    best = None
    # hoofdassen: kleinste omhullende rechthoek (randen van het grondplan)
    angs = []
    for i in range(len(pl)):
        a = math.atan2(pl[(i + 1) % len(pl)][1] - pl[i][1], pl[(i + 1) % len(pl)][0] - pl[i][0])
        _, _, _, _, Lu, Lv = frame(pl, a); angs.append((Lu * Lv, a))
    a0 = min(angs)[1]
    cands = [(0, 0)] + [(t, a0 + k * math.pi / 2) for t in (1, 2) for k in (0, 1)] + [(3, a0 + k * math.pi / 2) for k in range(4)]
    for t, a in cands:
        d, nn, cu, cv, Lu, Lv = frame(pl, a)
        if Lv < .8: continue
        u = S @ d - cu; v = S @ nn - cv; f = shapes(t, u, v, Lu, Lv)
        m = np.ones(len(Z), bool)
        for _ in range(3):
            A = np.stack([np.ones(m.sum()), f[m]], 1)
            if t == 0: e, rh = float(np.median(Z[m])), 0.
            else:
                (e, rh), *_ = np.linalg.lstsq(A, Z[m], rcond=None)
            res = Z - (e + rh * f); s = max(.35, 2.2 * float(np.median(np.abs(res[m]))))
            m = np.abs(res) < max(1.0, 2.5 * s)
            if m.sum() < 4: break
        if m.sum() < 4 or (t and not (.6 < rh < 16)): continue
        rms = float(np.sqrt(np.mean(np.minimum(np.abs(res), 2.5) ** 2)))
        score = rms + {0: 0, 1: .12, 2: .2, 3: .18}[t] + (1 - m.mean()) * .6
        if best is None or score < best[0]: best = (score, e, t, rh, a)
    if best is None: return None
    sc, e, t, rh, a = best
    return sc, float(e), t, float(rh), a, a0

def cut(P, a, s):  # grondplan in twee langs een lijn loodrecht op richting a, op afstand s
    from shapely.geometry import box
    from shapely import affinity
    big = 1e4; parts = []
    for half in (box(-big, -big, s, big), box(s, -big, big, big)):
        h = affinity.rotate(half, a, origin=(0, 0), use_radians=True); q = P.intersection(h)
        if q.geom_type == 'MultiPolygon': q = max(q.geoms, key=lambda g: g.area)
        parts.append(q if q.geom_type == 'Polygon' else None)
    return parts

def fitsplit(P, S, Z, depth=2):
    """Rijhuizen: hoofdvolume met zadeldak + lagere aanbouw. Splitst het grondplan als de LiDAR dat beter verklaart."""
    pl = np.array(P.exterior.coords)[:-1]
    r = fit(pl, S, Z)
    if r is None: return None
    best = (r[0], [(P, r)])
    if depth == 0 or r[0] < .4 or P.area < 30: return best
    ok = np.isfinite(Z)
    for a in (r[5], r[5] + math.pi / 2):
        d = np.array([math.cos(a), math.sin(a)]); u = pl @ d; us = S @ d
        for s in np.arange(u.min() + 2.5, u.max() - 2.4, 1.25):
            A_, B_ = cut(P, a, s)
            if A_ is None or B_ is None or A_.area < 8 or B_.area < 8: continue
            mA = us < s; mB = ~mA
            if (mA & ok).sum() < 4 or (mB & ok).sum() < 4: continue
            ra = fit(np.array(A_.exterior.coords)[:-1], S[mA], Z[mA]); rb = fit(np.array(B_.exterior.coords)[:-1], S[mB], Z[mB])
            if ra is None or rb is None: continue
            na, nb = (mA & ok).sum(), (mB & ok).sum(); tot = (ra[0] * na + rb[0] * nb) / (na + nb) + .15
            if tot < best[0] - .08: best = (tot, [(A_, ra), (B_, rb)], (mA, mB))
    if len(best[1]) == 2 and depth > 1:  # elk deel nog eens proberen te splitsen
        res = []; tot = 0; n = 0
        for (Q, rq), mm in zip(best[1], best[2]):
            sub = fitsplit(Q, S[mm], Z[mm], depth - 1); k = (mm & ok).sum(); tot += sub[0] * k; n += k; res += sub[1]
        if len(res) > 2: return (tot / n, res)
        return best[:2]
    return best[:2]

def run(fn):
    d = json.load(open(fn)); o = d.get('o', [50.8166, 5.1866]); LAT0, LON0 = o
    KX = 111320 * math.cos(math.radians(LAT0)); KZ = 110574
    loc = lambda lon, lat: np.stack([(np.asarray(lon) - LON0) * KX, -(np.asarray(lat) - LAT0) * KZ], -1)
    G = d['grid']; Hg = np.array(G['h']).reshape(G['nz'], G['nx'])
    def gy(x, z):
        fx = min(G['nx'] - 1.001, max(0, (x - G['x0']) / G['s'])); fz = min(G['nz'] - 1.001, max(0, (z - G['z0']) / G['s']))
        i, j = int(fx), int(fz); a, b = fx - i, fz - j
        return (Hg[j, i] * (1 - a) + Hg[j, i + 1] * a) * (1 - b) + (Hg[j + 1, i] * (1 - a) + Hg[j + 1, i + 1] * a) * b
    old = d['buildings']
    # oude bebouwing -> masker (25 m cellen) en klasse (kerk, stadhuis, abdij ... voor torens)
    CM = 25; mask = set(); oldP = []
    for b in old:
        q = np.array(b['p']); lon = q[:, 0] / KX + LON0; lat = -q[:, 1] / KZ + LAT0; X, Y = toL.transform(lon, lat)
        for x, y in zip(X, Y): mask.add((int(x // CM), int(y // CM)))
        oldP.append((Polygon(np.stack([X, Y], 1)).buffer(0), b))
    mask = {(a + i, c + j) for a, c in mask for i in (-1, 0, 1) for j in (-1, 0, 1)}
    need = {(int(a * CM // T), int(c * CM // T)) for a, c in mask}
    print(fn, len(old), 'oude gebouwen,', len(need), 'tegels')
    feats = {}
    for k in sorted(need):
        for f in T_(*k)['gbg']: feats[f['properties']['OIDN']] = f
    # ruimtelijke index op oude gebouwen
    from shapely import STRtree
    tree = STRtree([p for p, _ in oldP])
    out = []; stats = {}
    for f in feats.values():
        g = f['geometry']; rings = g['coordinates'] if g['type'] == 'Polygon' else max(g['coordinates'], key=lambda r: Polygon(r[0]).area)
        P = Polygon(rings[0]).buffer(0)
        if P.is_empty or P.area < 6: continue
        if P.geom_type != 'Polygon': P = max(P.geoms, key=lambda q: q.area)
        c = P.centroid
        if (int(c.x // CM), int(c.y // CM)) not in mask: continue
        P = P.simplify(.15)
        ring = np.array(P.exterior.coords)[:-1]
        lon, lat = toG.transform(ring[:, 0], ring[:, 1]); PL = Polygon(np.round(loc(lon, lat), 1)).buffer(0)
        if PL.geom_type != 'Polygon': continue
        # monsters: pixelcentra binnen het grondplan, 0,5 m van de rand
        x0, y0, x1, y1 = P.bounds; xs, ys = np.meshgrid(np.arange(math.floor(x0) + .5, x1, 1), np.arange(math.floor(y0) + .5, y1, 1))
        xs, ys = xs.ravel(), ys.ravel(); inner = P.buffer(-.5)
        m = contains_xy(inner if inner.area > 3 else P, xs, ys); xs, ys = xs[m], ys[m]
        Z = ndsm(xs, ys) if len(xs) else np.array([])
        lon2, lat2 = toG.transform(xs, ys); S = loc(lon2, lat2)
        cls = ''
        for i in tree.query(c):
            if oldP[i][0].contains(c): cls = oldP[i][1].get('c', ''); break
        if not cls and f['properties'].get('TYPE') == 2: cls = 'shed'
        kerk = cls in ('church', 'cathedral', 'chapel')
        fs = fitsplit(PL, S, Z, 0 if kerk else 2) if len(xs) >= 4 else None
        parts = fs[1] if fs else [(PL, None)]
        cx, cz = PL.centroid.x, PL.centroid.y; y = round(float(gy(cx, cz)), 1)
        col = np.median(ortho(lon2, lat2), 0) if len(xs) else None
        if len(parts) > 1: stats['split'] = stats.get('split', 0) + 1
        for Q, r in parts:
            pl = np.round(np.array(Q.exterior.coords)[:-1], 1)
            b = {'c': cls, 'y': y, 'p': pl.tolist()}
            if len(parts) > 1: b['g'] = 1  # deel van een groter gebouw (geen klasse-torens dubbel)
            if r:
                _, e, t, rh, a, _ = r
                b['h'] = round(min(max(e, 2.2), 60), 1)
                if t: b['r'] = [t, round(rh, 1), round(math.degrees(a) % 360, 1)]
                stats[t] = stats.get(t, 0) + 1
            else:
                b['h'] = 0; stats['?'] = stats.get('?', 0) + 1
            if col is not None: b['rc'] = '%02x%02x%02x' % tuple(int(v) for v in col)
            out.append(b)
    # Sint-Truiden: belfort en abdijtoren op dezelfde plek als voorheen, maar met de echte hoogte uit de LiDAR
    if 'o' not in d and not d.get('towers'):
        tw = []
        for b in old:
            p = np.array(b['p']); cx, cz = p[:, 0].mean(), p[:, 1].mean()
            A = abs(sum(p[i][0] * p[i - 1][1] - p[i - 1][0] * p[i][1] for i in range(len(p)))) / 2
            ang = math.atan2(p[1][1] - p[0][1], p[1][0] - p[0][0])
            if b.get('c') == 'public' and math.hypot(cx + 39, cz - 122) < 25: tw.append([cx, cz, b['y'], 30, 8, 12, ang, 8, 'c9b8a0'])
            if b.get('c') == 'monastery' and A > 5000:
                nq = min(p.tolist(), key=lambda q: math.hypot(*q)); dl = math.hypot(cx - nq[0], cz - nq[1]) or 1
                tw.append([nq[0] + (cx - nq[0]) / dl * 9, nq[1] + (cz - nq[1]) / dl * 9, b['y'], 40, 10, 7, ang, 4, ''])
        for t in tw:
            lon, lat = t[0] / KX + LON0, -t[1] / KZ + LAT0; X, Y = toL.transform(lon, lat)
            # de echte toren = hoogste LiDAR-punt in de buurt; toren daarheen verplaatsen
            R = 35 if t[7] == 8 else 45
            gx, gy_ = np.meshgrid(np.arange(-R, R + 1), np.arange(-R, R + 1)); gx, gy_ = gx.ravel(), gy_.ravel()
            Z = ndsm(X + gx, Y + gy_); Z[np.hypot(gx, gy_) > R] = np.nan
            if np.isfinite(Z).any():
                k = int(np.nanargmax(Z)); top = float(Z[k])
                lo, la = toG.transform(X + gx[k], Y + gy_[k]); q = loc(lo, la)
                print('toren', [round(v, 1) for v in t[:2]], '->', q.round(1).tolist(), 'oud', t[3] + t[5], 'LiDAR', round(top, 1))
                if top > 15: t[3] = round(top - t[5], 1); t[0], t[1] = float(q[0]), float(q[1])
            t[:2] = [round(t[0], 1), round(t[1], 1)]; t[6] = round(t[6], 3)
        d['towers'] = tw
    d['buildings'] = out
    cr = d.get('credit', '')
    if 'GRB' not in cr: d['credit'] = cr + ' · Gebouwen: GRB en DHMV II LiDAR © Digitaal Vlaanderen'
    json.dump(d, open(fn, 'w'), separators=(',', ':'))
    print(fn, len(out), 'GRB-gebouwen', stats)

if __name__ == '__main__':
    for fn in sys.argv[1:]: run(fn)
