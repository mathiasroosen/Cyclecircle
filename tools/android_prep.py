#!/usr/bin/env python3
"""Zet een Cyclecircle-wereld (stelvio.json) om naar binaire data voor de Godot-app in android/.
Gebruik: python3 tools/android_prep.py stelvio.json android/data/stelvio
Schrijft meta.json, mesh.bin (terrein, weg, gebouwen als float32-blokken) en ortho/*.jpg (luchtfoto's)."""
import sys, os, json, math, base64, io, struct, urllib.request, concurrent.futures as cf
import numpy as np
from scipy.spatial import cKDTree
from scipy.ndimage import map_coordinates
from PIL import Image

SRC, OUT = sys.argv[1], sys.argv[2]
CACHE = os.environ.get('CACHE', '/tmp/tiles')
os.makedirs(CACHE, exist_ok=True); os.makedirs(OUT + '/ortho', exist_ok=True)
d = json.load(open(SRC))
o0, o1 = d.get('o') or [50.8166, 5.1866]; KX = 111320 * math.cos(math.radians(o0)); KZ = 110574
ORTHO = d.get('ortho') or 'vl'
URLS = {
    'bz': 'https://geoservices.buergernetz.bz.it/mapproxy/service?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=p_bz-Orthoimagery:Aerial-2023-RGB&STYLE=default&TILEMATRIXSET=EPSG_3857&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=image/png',
    'vl': 'https://geo.api.vlaanderen.be/OMZ/wmts/1.0.0/omzrgb24vl/default/GoogleMapsVL/{z}/{y}/{x}.png',
    'ign': 'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&TILEMATRIXSET=PM&FORMAT=image/jpeg&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}',
}
URL = URLS.get(ORTHO, '')
CREDITS = {'bz': 'Luchtfoto © Provincie Bozen-Südtirol 2023 (CC BY 4.0)', 'vl': 'Luchtfoto © Digitaal Vlaanderen (2024)', 'ign': 'Orthophoto © IGN'}
BAKE = os.environ.get('BAKE', '1' if ORTHO == 'bz' else '0') == '1'
ALP = d.get('biome') in ('alpen', 'berg')

def to_local(lon, lat): return (lon - o1) * KX, -(lat - o0) * KZ
def to_ll(x, z): return x / KX + o1, -z / KZ + o0
def t2lon(fx, z): return fx / 2 ** z * 360 - 180
def t2lat(fy, z): return np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * fy / 2 ** z))))
def ll2t(lon, lat, z):
    n = 2 ** z; r = math.radians(lat)
    return (lon + 180) / 360 * n, (1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * n

def grid(G):
    if 'h' in G: return np.array(G['h'], dtype=np.float32).reshape(G['nz'], G['nx'])
    a = np.frombuffer(base64.b64decode(G['hb']), dtype='<u2').reshape(G['nz'], G['nx']).astype(np.float32)
    a[a == 65535] = np.nan; return a / 10
G = d['grid']; F = d.get('far') or G
FG, FF = grid(G), grid(F)

# route: heen tot de pas (drawTo), of een volledige lus
LOOP = 'drawTo' not in d
P = np.array(d['pts'][:d['drawTo'] + 1] if not LOOP else d['pts'] + [d['pts'][0]], dtype=np.float64)
seg = np.hypot(np.diff(P[:, 0]), np.diff(P[:, 1])); S = np.concatenate([[0], np.cumsum(seg)])
# fijner bemonsterde as voor afstand tot de weg
dense = []
for i in range(len(P) - 1):
    n = max(1, int(seg[i] / 1.0))
    for t in np.arange(n) / n: dense.append(P[i] + (P[i + 1] - P[i]) * t)
dense.append(P[-1]); dense = np.array(dense)
rtree = cKDTree(dense[:, :2])
coarse = dense[::2]; ctree = cKDTree(coarse[:, :2])

def sample(A, g, x, z):
    fx = (x - g['x0']) / g['s']; fz = (z - g['z0']) / g['s']
    return map_coordinates(A, [fz, fx], order=1, mode='nearest', cval=np.nan)
Ffill = np.nan_to_num(FF, nan=np.nanmean(FF))
def height(x, z):
    hf = sample(Ffill, F, x, z)
    # fijne grid: alleen als alle 4 buren geldig zijn (nan propageert bij order=1)
    fx = (x - G['x0']) / G['s']; fz = (z - G['z0']) / G['s']
    inside = (fx >= 0) & (fz >= 0) & (fx <= G['nx'] - 1) & (fz <= G['nz'] - 1)
    hg = map_coordinates(FG, [fz, fx], order=1, mode='nearest')
    ok = inside & np.isfinite(hg)
    h = np.where(ok, hg, hf)
    # weg uitvlakken: afgraven voor alle wegstukken in de buurt (haarspeldbochten liggen boven elkaar),
    # ophogen alleen voor het dichtstbijzijnde stuk
    q = np.stack([x.ravel(), z.ravel()], 1); hf_ = h.ravel().copy()
    dist, idx = ctree.query(q, k=40, distance_upper_bound=18)
    valid = np.isfinite(dist)
    t = np.where(valid, coarse[np.minimum(idx, len(coarse) - 1), 2] - .3, 0)
    w = np.clip(1 - (dist - 5.5) / 11.0, 0, 1); w = np.where(valid, w * w * (3 - 2 * w), 0)
    # eerst ophogen naar het dichtstbijzijnde stuk, daarna afgraven voor elk stuk in de buurt
    t0 = t[:, 0]; w0 = w[:, 0]
    hc = np.where(valid[:, 0] & (hf_ < t0), t0 * w0 + hf_ * (1 - w0), hf_)
    cut = np.where(hc[:, None] > t, t + (hc[:, None] - t) * (1 - w), hc[:, None])
    cut = np.where(valid, cut, np.inf).min(1)
    hc = np.minimum(hc, cut)
    h = hc.reshape(h.shape)
    return h, ok

fine_valid = np.isfinite(FG)
def has_fine(x0, z0, x1, z1):
    i0 = int(max(0, (x0 - G['x0']) / G['s'])); i1 = int(min(G['nx'], (x1 - G['x0']) / G['s'] + 1))
    j0 = int(max(0, (z0 - G['z0']) / G['s'])); j1 = int(min(G['nz'], (z1 - G['z0']) / G['s'] + 1))
    if i1 <= i0 or j1 <= j0: return False
    return bool(fine_valid[j0:j1, i0:i1].any())
def bounds(z, tx, ty):
    x0, z0 = to_local(t2lon(tx, z), float(t2lat(ty, z))); x1, z1 = to_local(t2lon(tx + 1, z), float(t2lat(ty + 1, z)))
    return x0, z0, x1, z1
def route_dist(b):
    x0, z0, x1, z1 = b; c = ((x0 + x1) / 2, (z0 + z1) / 2); r = math.hypot(x1 - x0, z1 - z0) / 2
    dd, _ = rtree.query(c); return max(0, dd - r)

# ---------- tegels kiezen ----------
lw, ln = to_ll(F['x0'], F['z0']); le, ls = to_ll(F['x0'] + (F['nx'] - 1) * F['s'], F['z0'] + (F['nz'] - 1) * F['s'])
ax, ay = ll2t(lw, ln, 13); bx, by = ll2t(le, ls, 13)
chunks = []  # (z, tx, ty, n, tex)
for tx in range(int(ax), int(bx) + 1):
    for ty in range(int(ay), int(by) + 1):
        b = bounds(13, tx, ty)
        if 'far' not in d or has_fine(*b):
            for cx in range(4):
                for cy in range(4):
                    z, X, Y = 15, tx * 4 + cx, ty * 4 + cy; bb = bounds(15, X, Y)
                    f = has_fine(*bb); rd = route_dist(bb)
                    if 'far' not in d:
                        if not f: continue
                        nn = int(min(70, max(14, round(840 / G['s'] / 7) * 7)))
                        chunks.append(dict(z=15, x=X, y=Y, n=nn if rd < 1500 else 14, tex=17 if rd < 320 else 15))
                    else:
                        chunks.append(dict(z=15, x=X, y=Y, n=70 if f else 14, tex=17 if rd < 320 else (16 if f else 15)))
        else:
            chunks.append(dict(z=13, x=tx, y=ty, n=56, tex=14))
print('chunks', len(chunks), {t: sum(c['tex'] == t for c in chunks) for t in (14, 15, 16, 17)})

# ---------- luchtfoto's ----------
def fetch(z, x, y):
    if not URL: return None
    p = f'{CACHE}/{ORTHO}_{z}_{x}_{y}.jpg' if ORTHO != 'bz' else f'{CACHE}/{z}_{x}_{y}.jpg'
    if not os.path.exists(p):
        for k in range(4):
            try:
                b = urllib.request.urlopen(URL.format(z=z, x=x, y=y), timeout=30).read(); open(p, 'wb').write(b); break
            except Exception as e:
                if k == 3: print('fout', z, x, y, e); return None
    b = open(p, 'rb').read()
    if len(b) < 1500: return None
    try: return Image.open(io.BytesIO(b)).convert('RGB')
    except Exception: return None
def mosaic(c):
    k = c['tex'] - c['z']; m = 2 ** k; im = Image.new('RGB', (256 * m, 256 * m), (0, 0, 0)); got = 0
    for i in range(m):
        for j in range(m):
            t = fetch(c['tex'], c['x'] * m + i, c['y'] * m + j)
            if t: im.paste(t, (256 * i, 256 * j)); got += 1
    return im, got / (m * m)
def do_tex(c):
    name = f"{c['z']}_{c['x']}_{c['y']}"; im, cov = mosaic(c); c['cov'] = round(cov, 2)
    if cov > 0:
        a = np.asarray(im); c['blank'] = bool((a.max(2) < 8).mean() > .5)
        im.save(f'{OUT}/ortho/{name}.jpg', quality=86 if c['tex'] == 17 else 84)
        if c['tex'] == 17:  # lage versie voor op afstand
            im.resize((256, 256), Image.LANCZOS).save(f'{OUT}/ortho/{name}_lo.jpg', quality=86)
    c['img'] = name if cov > 0 else None
def no_tex(c):
    c['img'] = None; c['remote'] = 1 if URL else 0
if BAKE:
    with cf.ThreadPoolExecutor(16) as ex: list(ex.map(do_tex, chunks))
else:
    for c in chunks: no_tex(c)
print('zonder luchtfoto', sum(1 for c in chunks if not c['img']))

# ---------- meshes ----------
blob = io.BytesIO(); entries = []
def put(arr): off = blob.tell(); b = np.ascontiguousarray(arr).tobytes(); blob.write(b); return [off, len(b)]
def terrain(c, n):
    z = c['z']; i = np.arange(-1, n + 2); I, J = np.meshgrid(i, i)  # rand = rok
    ii = np.clip(I, 0, n); jj = np.clip(J, 0, n)
    lon = t2lon(c['x'] + ii / n, z); lat = t2lat(c['y'] + jj / n, z)
    x = (lon - o1) * KX; zz = -(lat - o0) * KZ
    h, _ = height(x, zz)
    skirt = (I != ii) | (J != jj); h = np.where(skirt, h - 8, h)
    pos = np.stack([x, h, zz], -1).astype(np.float32)
    # normalen uit centrale verschillen op de binnengrid
    hi = h.copy(); hi[skirt] = np.nan
    hp = np.pad(h[1:-1, 1:-1], 1, mode='edge')
    xs = np.pad(x[1:-1, 1:-1], 1, mode='edge'); zs = np.pad(zz[1:-1, 1:-1], 1, mode='edge')
    dx = (np.roll(hp, -1, 1) - np.roll(hp, 1, 1)) / (np.roll(xs, -1, 1) - np.roll(xs, 1, 1) + 1e-9)
    dz = (np.roll(hp, -1, 0) - np.roll(hp, 1, 0)) / (np.roll(zs, -1, 0) - np.roll(zs, 1, 0) + 1e-9)
    dx[:, [0, 1, -2, -1]] = dx[:, [2, 2, -3, -3]]; dz[[0, 1, -2, -1], :] = dz[[2, 2, -3, -3], :]
    nr = np.stack([-dx, np.ones_like(dx), -dz], -1); nr /= np.linalg.norm(nr, axis=-1, keepdims=True)
    return pos.reshape(-1, 3), nr.astype(np.float32).reshape(-1, 3), float(np.nanmin(hi)), float(np.nanmax(hi))
for c in chunks:
    p, nr, lo, hi = terrain(c, c['n'])
    org = np.array([(p[:, 0].min() + p[:, 0].max()) / 2, lo, (p[:, 2].min() + p[:, 2].max()) / 2], np.float32); c['org'] = [float(v) for v in org]
    c['pos'] = put(p - org); c['nrm'] = put(nr); c['ymin'] = lo; c['ymax'] = hi
    if c['n'] >= 56:
        p2, n2, _, _ = terrain(c, c['n'] // 7 * 2 if c['n'] == 70 else 14); c['n2'] = c['n'] // 7 * 2 if c['n'] == 70 else 14; c['pos2'] = put(p2 - org); c['nrm2'] = put(n2)
    b = bounds(c['z'], c['x'], c['y']); c['b'] = [round(v, 1) for v in b]

# weg: lint langs de route, breedte 6.2 m, in stukken van ~400 m
W = 3.1
tang = np.zeros((len(P), 2)); tang[1:-1] = P[2:, :2] - P[:-2, :2]; tang[0] = P[1, :2] - P[0, :2]; tang[-1] = P[-1, :2] - P[-2, :2]
tang /= np.linalg.norm(tang, axis=1, keepdims=True) + 1e-9; nrm2 = np.stack([-tang[:, 1], tang[:, 0]], 1)
roads = []; i0 = 0
cobr = [(a, b) for a, b in d.get('cob', []) if b > a]
bounds_c = sorted(set([a for a, b in cobr] + [b for a, b in cobr]))
def is_cob(i): return any(a <= i < b for a, b in cobr)
while i0 < len(P) - 1:
    i1 = min(len(P) - 1, int(np.searchsorted(S, S[i0] + 400)) + 1)
    nb = [b for b in bounds_c if i0 < b < i1]
    if nb: i1 = nb[0]
    idx = np.arange(i0, i1 + 1); L = P[idx, :2] + nrm2[idx] * W; R = P[idx, :2] - nrm2[idx] * W; y = P[idx, 2]
    # rijbaan + berm (bermrand 0.6 m iets lager)
    pos = []; uv = []
    for k, (off, dy, u) in enumerate([(W + .8, -.18, -0.13), (W, 0, 0), (-W, 0, 1), (-W - .8, -.18, 1.13)]):
        q = P[idx, :2] + nrm2[idx] * off; pos.append(np.stack([q[:, 0], y + dy, q[:, 1]], 1)); uv.append(np.stack([np.full(len(idx), u), S[idx] / 6.2], 1))
    pos = np.stack(pos, 1).astype(np.float32).reshape(-1, 3); uv = np.stack(uv, 1).astype(np.float32).reshape(-1, 2)
    m = len(idx); tri = []
    for a in range(m - 1):
        for s in range(3):
            v0 = a * 4 + s; v1 = v0 + 1; v2 = v0 + 4; v3 = v1 + 4
            tri += [v0, v2, v1, v1, v2, v3]
    org = pos.mean(0).astype(np.float32)
    roads.append(dict(cob=1 if is_cob(i0) else 0, org=[float(v) for v in org], pos=put(pos - org), uv=put(uv), idx=put(np.array(tri, np.int32)), s0=float(S[i0]), c=[float(P[(i0 + i1) // 2, 0]), float(P[(i0 + i1) // 2, 2]), float(P[(i0 + i1) // 2, 1])]))
    i0 = i1

# bomen (LiDAR-toppen): x, y, z, hoogte
if d.get('trees'):
    T = np.array(d['trees'], dtype=np.float32).reshape(-1, 3); tx = T[:, 0] / 2; tz = T[:, 1] / 2; th = np.clip(T[:, 2], 4, 40)
    dd, _ = rtree.query(np.stack([tx, tz], 1)); keep = dd > 5 + .3 * th
    ty, _ = height(tx[keep], tz[keep])
    trees = np.stack([tx[keep], ty, tz[keep], th[keep]], 1).astype(np.float32)
else:
    trees = np.zeros((0, 4), np.float32)
tree_off = put(trees)

# gebouwen: muren + zadeldak op het kleinste omhullende rechthoek
def build_mesh(bl):
    pos, nr, uv, col = [], [], [], []
    def quad(a, b, c, e, n, u0, u1, v0, v1, k):
        for p_, t_ in ((a, (u0, v0)), (b, (u1, v0)), (c, (u1, v1)), (a, (u0, v0)), (c, (u1, v1)), (e, (u0, v1))):
            pos.append(p_); nr.append(n); uv.append(t_); col.append(k)
    def tri(a, b, c, n, k):
        for p_ in (a, b, c): pos.append(p_); nr.append(n); uv.append((p_[0] / 3, p_[2] / 3)); col.append(k)
    roofc = [0.0, 0.0, 0.0]
    for B in bl:
        p = np.array(B['p'], dtype=np.float64)
        if len(p) < 3: continue
        if np.allclose(p[0], p[-1]): p = p[:-1]
        area = .5 * np.sum(p[:, 0] * np.roll(p[:, 1], -1) - np.roll(p[:, 0], -1) * p[:, 1])
        if abs(area) < 12: continue
        if area < 0: p = p[::-1]
        hh = B['h'] or (6.4 if abs(area) < 250 else 8.8)
        ys, _ = height(p[:, 0], p[:, 1]); base = float(np.min(ys)) - .5; top = float(np.max(ys)) + hh
        # rechthoek via PCA
        cen = p.mean(0); u, s_, vt = np.linalg.svd(p - cen); ax = vt[0]; ay_ = vt[1]
        pa = (p - cen) @ ax; pb = (p - cen) @ ay_
        wid = pb.max() - pb.min(); ridge = top + min(5, wid * .45)
        k = len(entries_b) % 3
        rcs = B.get('rc')
        rgb = [int(rcs[i:i + 2], 16) / 255 for i in (0, 2, 4)] if rcs else [0.0, 0.0, 0.0]
        for i in range(len(p)):
            a_, b_ = p[i], p[(i + 1) % len(p)]; e = b_ - a_; L = math.hypot(*e)
            if L < .1: continue
            n = (e[1] / L, 0, -e[0] / L)
            quad((a_[0], base, a_[1]), (b_[0], base, b_[1]), (b_[0], top, b_[1]), (a_[0], top, a_[1]), n, 0, L / 3, (top - base) / 3, 0, (0.0, 0.0, 0.0, 0.0))
        # dak: daklijn langs hoofdas; hoogte per hoekpunt volgens afstand tot de as
        mid = (pb.max() + pb.min()) / 2; half = wid / 2 + 1e-6
        # dakvlak: verdeel polygon in waaier vanuit middelpunt, hoogte lineair met |pb - mid|
        def rh(q):
            t = abs(((q - cen) @ ay_) - mid) / half; return ridge - (ridge - top) * min(1, t)
        cpt = cen + ay_ * mid
        for i in range(len(p)):
            a_, b_ = p[i], p[(i + 1) % len(p)]
            A = np.array([a_[0], rh(a_), a_[1]]); Bv = np.array([b_[0], rh(b_), b_[1]])
            # splits rand zodat de nok erin zit
            C = np.array([cpt[0], ridge, cpt[1]]) if True else None
            nn = np.cross(Bv - A, C - A); nn = -nn / (np.linalg.norm(nn) + 1e-9)
            if nn[1] < 0: nn = -nn
            tri(tuple(A), tuple(C), tuple(Bv), tuple(nn), (1.0, rgb[0], rgb[1], rgb[2]))
        entries_b.append(1)
    if not pos: return None
    return np.array(pos, np.float32), np.array(nr, np.float32), np.array(uv, np.float32), np.array(col, np.float32)
import android_bld
blds = []
_st = next((l for l in d.get('landuse', []) if l.get('c') == 'stadium' and 'stayen' in (l.get('n') or '').lower()), None)
if _st is not None:  # het stadion zelf wordt in de app gebouwd (tribunes, veld, supporters)
    _q = _st['p']
    def _in(x, z):
        ins = False; j = len(_q) - 1
        for i in range(len(_q)):
            if (_q[i][1] > z) != (_q[j][1] > z) and x < (_q[j][0] - _q[i][0]) * (z - _q[i][1]) / (_q[j][1] - _q[i][1] + 1e-12) + _q[i][0]: ins = not ins
            j = i
        return ins
    n0 = len(d['buildings'])
    d = dict(d, buildings=[b for b in d['buildings'] if not _in(*np.mean(b['p'], 0))])
    print('gebouwen in het stadion weggelaten:', n0 - len(d['buildings']))
for cl in android_bld.build(d, ground=lambda x, z: float(height(np.array([x]), np.array([z]))[0][0])):
    blds.append(dict(org=[float(v) for v in cl['org']], c=[float(v) for v in cl['c']],
                     s={str(k): dict(pos=put(v[0]), nrm=put(v[1]), uv=put(v[2]), col=put(v[3])) for k, v in cl['s'].items()}))


# ---------- gras langs de weg (kleur uit de luchtfoto) ----------
_imgcache = {}
def ortho_px(lon, lat):
    fx, fy = ll2t(lon, lat, 17); cx, cy = int(fx // 4), int(fy // 4)
    k = f'15_{cx}_{cy}'
    if BAKE and k not in _imgcache:
        f = f'{OUT}/ortho/{k}.jpg'
        _imgcache[k] = np.asarray(Image.open(f).convert('RGB')) if os.path.exists(f) and os.path.exists(f'{OUT}/ortho/{k}_lo.jpg') else None
    if not BAKE:
        tx_, ty_ = int(fx), int(fy); k2 = (tx_, ty_)
        if k2 not in _imgcache:
            t = fetch(17, tx_, ty_); _imgcache[k2] = np.asarray(t) if t is not None else None
        im = _imgcache[k2]
        if im is None: return None
        return im[min(255, int((fy - ty_) * 256)), min(255, int((fx - tx_) * 256))]
    im = _imgcache[k]
    if im is None: return None
    px = int((fx - cx * 4) * 256); py = int((fy - cy * 4) * 256)
    return im[min(1023, max(0, py)), min(1023, max(0, px))]
rng = np.random.default_rng(11)
gr = []; walls_l = []; walls_r = []
for i in range(0, len(dense) - 2, 2):
    p0 = dense[i]; t_ = dense[min(len(dense) - 1, i + 2)] - dense[max(0, i - 2)]
    t2 = t_[:2] / (np.linalg.norm(t_[:2]) + 1e-9); nrm_ = np.array([-t2[1], t2[0]])
    for side in (-1, 1):
        for off in np.arange(4.2, 11.5, 1.1):
            o = off + rng.uniform(-.4, .4); a = p0[:2] + nrm_ * side * o + t2 * rng.uniform(-.8, .8)
            if rtree.query(a)[0] < 3.9: continue
            lon, lat = to_ll(a[0], a[1]); c = ortho_px(lon, lat) if URL else None
            if c is None and URL: continue
            if c is None:
                if rng.random() < .45: continue
                c = (rng.uniform(70, 95), rng.uniform(100, 125), rng.uniform(55, 70))
            r_, g_, b_ = [int(v) for v in c]
            if not (g_ > r_ * 1.02 and g_ > b_ * 1.05 and 35 < g_ < 200): continue
            gr.append((a[0], a[1], r_ / 255, g_ / 255, b_ / 255))
gr = np.array(gr, np.float64).reshape(-1, 5)
gy, _ = height(gr[:, 0], gr[:, 1])
grass = np.stack([gr[:, 0], gy, gr[:, 1], gr[:, 2], gr[:, 3], gr[:, 4]], 1).astype(np.float32)
grass_off = put(grass)
print('graspollen', len(grass))

# ---------- bomen uit de luchtfoto (donkergroene kruinen) voor werelden zonder LiDAR-bomen ----------
if len(trees) == 0 and URL:
    bc = np.array([np.mean(b['p'], 0) for b in d['buildings']]) if d['buildings'] else np.zeros((1, 2)) + 1e9
    btree = cKDTree(bc)
    xs = np.arange(dense[:, 0].min() - 250, dense[:, 0].max() + 250, 6.5); zs = np.arange(dense[:, 1].min() - 250, dense[:, 1].max() + 250, 6.5)
    X, Z = np.meshgrid(xs, zs); X = X.ravel() + rng.uniform(-2.5, 2.5, X.size); Z = Z.ravel() + rng.uniform(-2.5, 2.5, Z.size)
    dd, _ = rtree.query(np.stack([X, Z], 1)); m = (dd > 7.5) & (dd < 240); X, Z = X[m], Z[m]
    db, _ = btree.query(np.stack([X, Z], 1)); m = db > 9; X, Z = X[m], Z[m]
    keep = []
    for x_, z_ in zip(X, Z):
        lon, lat = to_ll(x_, z_); c = ortho_px(lon, lat)
        if c is None: keep.append(False); continue
        r_, g_, b_ = [int(v) for v in c]; lum = .3 * r_ + .55 * g_ + .15 * b_
        keep.append(g_ >= r_ and g_ > b_ * 1.02 and lum < 85 and lum > 18)
    keep = np.array(keep, bool); X, Z = X[keep], Z[keep]
    if len(X):
        Y, _ = height(X, Z); H = rng.uniform(9, 22, len(X))
        trees = np.stack([X, Y, Z, H], 1).astype(np.float32); tree_off = put(trees)
    print('bomen uit luchtfoto', len(trees))
elif len(trees) == 0:
    # geen luchtfoto: losse bomenrijen langs de weg en bosjes in parken/bos
    pts_ = []
    for i in range(0, len(dense), 14):
        p0 = dense[i]; t_ = dense[min(len(dense) - 1, i + 3)] - dense[max(0, i - 3)]; t2 = t_[:2] / (np.linalg.norm(t_[:2]) + 1e-9); nrm_ = np.array([-t2[1], t2[0]])
        for side in (-1, 1):
            if rng.random() < .45: pts_.append(p0[:2] + nrm_ * side * rng.uniform(9, 14))
    for lu in d.get('landuse', []):
        if lu.get('c') in ('forest', 'wood', 'park', 'orchard'):
            q = np.array(lu['p']); lo_, hi_ = q.min(0), q.max(0); A = (hi_ - lo_).prod()
            cand = rng.uniform(lo_, hi_, (int(min(600, A / 90)), 2))
            ins = np.zeros(len(cand), bool); xj, zj = q[-1]
            for xi, zi in q:
                cr = ((zi > cand[:, 1]) != (zj > cand[:, 1])) & (cand[:, 0] < (xj - xi) * (cand[:, 1] - zi) / (zj - zi + 1e-12) + xi)
                ins ^= cr; xj, zj = xi, zi
            pts_ += list(cand[ins])
    if pts_:
        Q = np.array(pts_); dd, _ = rtree.query(Q); Q = Q[dd > 7.5]
        Y, _ = height(Q[:, 0], Q[:, 1]); H = rng.uniform(8, 18, len(Q))
        trees = np.stack([Q[:, 0], Y, Q[:, 1], H], 1).astype(np.float32); tree_off = put(trees)

# ---------- stenen muurtjes aan de dalkant ----------
def wall_pieces():
    out = []
    for side in (-1, 1):
        run = []
        def flush():
            if len(run) > 3: out.append((side, list(run)))
            run.clear()
        for i in range(0, len(P)):
            q = P[i]; nn = nrm2[i]
            a = q[:2] + nn * side * (W + .9); b = q[:2] + nn * side * (W + 7)
            hb_, _ = height(np.array([b[0]]), np.array([b[1]]))
            if rtree.query(b)[0] < 6.5: flush(); continue
            if q[2] - hb_[0] > 1.4: run.append(i)
            else: flush()
        flush()
    return out
pieces = wall_pieces()
wall_meshes = []
for side, idxs in pieces:
    for k0 in range(0, len(idxs) - 1, 120):
        ii = idxs[k0:k0 + 121]
        if len(ii) < 3: continue
        pos, nr, uv, tri = [], [], [], []
        L = 0.0
        for j, i in enumerate(ii):
            q = P[i]; nn = nrm2[i] * side; y = q[2]
            inner = q[:2] + nn * (W + .75); outer = q[:2] + nn * (W + 1.2)
            if j > 0: L += math.hypot(*(P[i, :2] - P[ii[j - 1], :2]))
            top = y + .62; low = y - 1.6
            u = L / 1.6
            # vier hoekpunten per doorsnede: binnen-onder, binnen-boven, buiten-boven, buiten-onder (met eigen normalen per vlak)
            for (pt, yy, n_, v) in ((inner, y - .3, (-nn[0], 0, -nn[1]), .55), (inner, top, (-nn[0], 0, -nn[1]), 0),
                                    (inner, top, (0, 1, 0), 0), (outer, top, (0, 1, 0), .28),
                                    (outer, top, (nn[0], 0, nn[1]), 0), (outer, low, (nn[0], 0, nn[1]), 1.4)):
                pos.append((pt[0], yy, pt[1])); nr.append(n_); uv.append((u, v))
        m = len(ii)
        for j in range(m - 1):
            for f in range(3):
                a0 = j * 6 + f * 2; a1 = a0 + 1; b0 = a0 + 6; b1 = a1 + 6
                tri += [a0, b0, a1, a1, b0, b1] if side > 0 else [a0, a1, b0, a1, b1, b0]
        pos = np.array(pos, np.float32); org = pos.mean(0).astype(np.float32)
        wall_meshes.append(dict(org=[float(v) for v in org], pos=put(pos - org), nrm=put(np.array(nr, np.float32)), uv=put(np.array(uv, np.float32)), idx=put(np.array(tri, np.int32))))
# steunmuren: verticale stenen wand onder beide wegranden (zichtbaar waar het terrein lager ligt)
for k0 in range(0, len(P) - 1, 150):
    ii = list(range(k0, min(len(P), k0 + 151)))
    for side in (-1, 1):
        pos, nr, uv, tri = [], [], [], []; L = 0.0
        for j, i in enumerate(ii):
            q = P[i]; nn = nrm2[i] * side; e = q[:2] + nn * (W + .8)
            if j > 0: L += math.hypot(*(P[i, :2] - P[ii[j - 1], :2]))
            for yy, v in ((q[2] - .2, 0), (q[2] - 5.0, 3.0)):
                pos.append((e[0], yy, e[1])); nr.append((nn[0], 0, nn[1])); uv.append((L / 1.6, v))
        for j in range(len(ii) - 1):
            a0 = j * 2; a1 = a0 + 1; b0 = a0 + 2; b1 = a0 + 3
            tri += [a0, b0, a1, a1, b0, b1] if side > 0 else [a0, a1, b0, a1, b1, b0]
        pos = np.array(pos, np.float32); org = pos.mean(0).astype(np.float32)
        wall_meshes.append(dict(org=[float(v) for v in org], pos=put(pos - org), nrm=put(np.array(nr, np.float32)), uv=put(np.array(uv, np.float32)), idx=put(np.array(tri, np.int32))))
print('muurstukken', len(wall_meshes))

# hoogteraster voor de app (camera boven het terrein houden): 12 m over het fijne gebied, 60 m daarbuiten
def hgrid(g, step):
    xs = g['x0'] + np.arange(g['nx']) * g['s']; zs = g['z0'] + np.arange(g['nz']) * g['s']
    X, Z = np.meshgrid(xs, zs); H, _ = height(X, Z); return np.round(H * 10).astype('<u2')
hb_f = hgrid(G, 12); hb_F = hgrid(F, 60)
heights = dict(fine=put(hb_f), far=put(hb_F), gf=[G['x0'], G['z0'], G['s'], G['nx'], G['nz']], gF=[F['x0'], F['z0'], F['s'], F['nx'], F['nz']])
open(OUT + '/mesh.bin', 'wb').write(blob.getvalue())
# ---------- Stayen (stadion met supporters) ----------
def frame_of(poly):
    poly = np.array(poly, float); c0 = poly.mean(0); best = 0; ax = np.array([1.0, 0.0])
    for i in range(len(poly)):
        e = poly[(i + 1) % len(poly)] - poly[i]; l = np.hypot(*e)
        if l > best: best = l; ax = e / l
    pr = np.array([-ax[1], ax[0]]); u = (poly - c0) @ ax; v = (poly - c0) @ pr
    cu, cv = (u.min() + u.max()) / 2, (v.min() + v.max()) / 2
    return c0 + ax * cu + pr * cv, ax, u.max() - u.min(), v.max() - v.min()
stadium = None
st = next((l for l in d.get('landuse', []) if l.get('c') == 'stadium' and 'stayen' in (l.get('n') or '').lower()), None)
if st is not None:
    sc = np.array(st['p'], float).mean(0)
    pitches = sorted(((np.hypot(*(np.array(l['p'], float).mean(0) - sc)), l) for l in d['landuse'] if l.get('c') == 'pitch'), key=lambda t: t[0])
    if pitches and pitches[0][0] < 80:
        c_, ax_, L_, B_ = frame_of(pitches[0][1]['p'])
    else:
        c_, ax_, L_, B_ = frame_of(st['p']); L_, B_ = min(L_, 105), min(B_, 68)
    y0 = float(st.get('y') or height(np.array([c_[0]]), np.array([c_[1]]))[0][0])
    srng = np.random.default_rng(4242); fans = []
    spoly = np.array(st['p'], float)
    def inpoly(x, z, q):
        ins = False; j = len(q) - 1
        for i in range(len(q)):
            if (q[i][1] > z) != (q[j][1] > z) and x < (q[j][0] - q[i][0]) * (z - q[i][1]) / (q[j][1] - q[i][1] + 1e-12) + q[i][0]: ins = not ins
            j = i
        return ins
    tries = 0
    while len(fans) < 420 and tries < 20000:
        tries += 1; a = srng.random() * 6.283; rr = max(L_, B_) / 2 + 28 + srng.random() * 55
        x, z = c_[0] + math.cos(a) * rr, c_[1] + math.sin(a) * rr
        if inpoly(x, z, spoly) or rtree.query((x, z))[0] < 3.2: continue
        y = float(height(np.array([x]), np.array([z]))[0][0])
        fans.append([x, y, z, math.atan2(c_[0] - x, c_[1] - z) + (srng.random() - .5) * 1.2])
    # supporters langs het parcours bij het stadion
    for i in range(0, len(P) - 1):
        q0, q1 = P[i], P[i + 1]
        if np.hypot(q0[0] - c_[0], q0[1] - c_[1]) > 260: continue
        e = np.array([q1[0] - q0[0], q1[1] - q0[1]]); l = np.hypot(*e) or 1
        for sd in (1, -1):
            if srng.random() < .45: continue
            off = 4.6 + srng.random() * 1.6
            fx, fz = q0[0] - e[1] / l * off * sd, q0[1] + e[0] / l * off * sd
            fans.append([fx, float(height(np.array([fx]), np.array([fz]))[0][0]), fz, math.atan2(c_[0] - q0[0], c_[1] - q0[1]) + srng.random() - .5])
    stadium = dict(c=[float(c_[0]), float(c_[1])], ax=[float(ax_[0]), float(ax_[1])], L=float(L_), B=float(B_), y0=y0, fans=put(np.array(fans, np.float32)), nfans=len(fans))
    print('stadion', stadium['c'], round(L_), round(B_), 'supporters', len(fans))

meta = dict(name=d.get('name', ''), o=[o0, o1], KX=KX, KZ=KZ, credit=d.get('credit', '') + (' · ' + CREDITS[ORTHO] if ORTHO in CREDITS else ''),
            route=put(np.stack([P[:, 0], P[:, 2], P[:, 1]], 1).astype(np.float32)) if False else None,
            chunks=[{k: v for k, v in c.items()} for c in chunks], roads=roads, trees=tree_off, ntrees=len(trees), buildings=blds,
            heights=heights, grass=grass_off, ngrass=len(grass), walls=wall_meshes, wp=[w for w in d['wp'] if w['i'] <= d.get('drawTo', 10 ** 9)], hairpins=[h for h in d.get('hairpins', []) if h[0] <= d.get('drawTo', 10 ** 9)], loop=LOOP, biome=d.get('biome') or 'vlaanderen', ortho=ORTHO, url=URL, bake=BAKE, cob=d.get('cob', []), streets=d['streets'], stadium=stadium)
# route apart (x, y, z)
rp = np.stack([P[:, 0], P[:, 2], P[:, 1]], 1).astype(np.float32)
open(OUT + '/route.bin', 'wb').write(rp.tobytes())
json.dump(meta, open(OUT + '/meta.json', 'w'), separators=(',', ':'))
print('mesh.bin', blob.tell() / 1e6, 'MB; bomen', len(trees), '; gebouwcellen', len(blds), '; wegstukken', len(roads))
