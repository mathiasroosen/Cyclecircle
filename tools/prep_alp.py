# Echte bergklim bouwen uit open data (eerste versie: Passo dello Stelvio vanuit Prato).
# python prep_alp.py raw.json wp.json out.json "Naam"   (env: BZ10=grof Zuid-Tirol-DTM als GeoTIFF, FLAGS=bruggen/tunnels)
#   raw.json: Overture-wegen/gebouwen (tools/fetch.py), wp.json: waypoints (heen en terug mag)
# Hoogte: Zuid-Tirol DTM 2,5 m (CC0) + DSM 2,5 m voor echte boomposities; buiten Zuid-Tirol Mapzen Terrain Tiles.
# Rasters: base64 uint16 in decimeter (65535 = geen data). Uitvoer: fijn raster (12 m) in een gang rond de weg, grof raster (60 m) voor het panorama,
# bomen op de echte boomtoppen (DSM - DTM) en de haarspeldbochten met hun nummer.
import json, math, heapq, os, sys, base64, io, urllib.request, concurrent.futures as cf
import numpy as np, tifffile
from PIL import Image
from pyproj import Transformer
from scipy import ndimage

raw, wpf, out, name = sys.argv[1:5]
LAT0, LON0 = float(os.environ.get('LAT0', 46.575)), float(os.environ.get('LON0', 10.52))
CACHE = os.environ.get('CACHE', '/tmp/alp')
FS, FAR, CORR, FARM = 12.0, 60.0, 650.0, 6000.0  # fijn raster, grof raster, gangbreedte, panoramarand
KX = 111320 * math.cos(math.radians(LAT0)); KZ = 110574
P = lambda lon, lat: ((lon - LON0) * KX, -(lat - LAT0) * KZ)
inv = lambda x, z: (x / KX + LON0, -z / KZ + LAT0)
to25832 = Transformer.from_crs(4326, 25832, always_xy=True)
os.makedirs(CACHE + '/bz', exist_ok=True); os.makedirs(CACHE + '/tt', exist_ok=True)

# ---------- hoogtebronnen ----------
WCS = 'https://geoservices9.civis.bz.it/geoserver/ows?service=WCS&version=2.0.1&request=GetCoverage&format=image/tiff'
T = 1000  # tegels van 1 km (400 x 400 px)
def bzfile(kind, e, n): return f'{CACHE}/bz/{kind}_{e}_{n}.npy'
def bzfetch(kind, e, n):
    f = bzfile(kind, e, n)
    if os.path.exists(f): return
    cov = {'dtm': 'p_bz-Elevation__DigitalTerrainModel-2.5m', 'dsm': 'p_bz-Elevation__DigitalElevationModel-2.5m'}[kind]
    u = f'{WCS}&coverageId={cov}&subset=E({e*T},{(e+1)*T})&subset=N({n*T},{(n+1)*T})'
    for k in range(4):
        try:
            b = urllib.request.urlopen(u, timeout=120).read(); a = tifffile.imread(io.BytesIO(b)).astype(np.float32); break
        except Exception as ex:
            if k == 3: raise
    a[a < -100] = np.nan
    np.save(f, a)
_bz = {}
def bztile(kind, e, n):
    k = (kind, e, n)
    if k not in _bz:
        bzfetch(kind, e, n); _bz[k] = np.load(bzfile(kind, e, n))
    return _bz[k]
def bz(kind, E, N):
    """bilineair uit de 2,5 m-tegels; NaN buiten Zuid-Tirol"""
    E = np.asarray(E, float); N = np.asarray(N, float); res = np.full(E.shape, np.nan)
    te, tn = np.floor(E / T).astype(int), np.floor(N / T).astype(int)
    for (e, n) in set(zip(te.ravel().tolist(), tn.ravel().tolist())):
        m = (te == e) & (tn == n); a = bztile(kind, e, n)
        fx = (E[m] - e * T) / 2.5 - .5; fy = ((n + 1) * T - N[m]) / 2.5 - .5
        x0 = np.clip(np.floor(fx).astype(int), 0, 398); y0 = np.clip(np.floor(fy).astype(int), 0, 398)
        ax = np.clip(fx - x0, 0, 1); ay = np.clip(fy - y0, 0, 1)
        res[m] = (a[y0, x0] * (1 - ax) + a[y0, x0 + 1] * ax) * (1 - ay) + (a[y0 + 1, x0] * (1 - ax) + a[y0 + 1, x0 + 1] * ax) * ay
    return res
def prefetch(kind, keys):
    with cf.ThreadPoolExecutor(6) as ex: list(ex.map(lambda k: bzfetch(kind, *k), keys))
TZ = 12; _tt = {}
def tt(lon, lat):
    lon = np.asarray(lon, float); lat = np.asarray(lat, float); n = 2 ** TZ
    fx = (lon + 180) / 360 * n * 256 - .5; fy = (1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * n * 256 - .5
    def px(gx, gy):
        out_ = np.empty(gx.shape)
        for (a, b) in set(zip((gx // 256).ravel().tolist(), (gy // 256).ravel().tolist())):
            if (a, b) not in _tt:
                f = f'{CACHE}/tt/{TZ}_{a}_{b}.png'
                if not os.path.exists(f): urllib.request.urlretrieve(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{TZ}/{a}/{b}.png', f)
                q = np.asarray(Image.open(f).convert('RGB')).astype(float); _tt[(a, b)] = q[..., 0] * 256 + q[..., 1] + q[..., 2] / 256 - 32768
            m = (gx // 256 == a) & (gy // 256 == b); out_[m] = _tt[(a, b)][gy[m] % 256, gx[m] % 256]
        return out_
    x0 = np.floor(fx).astype(int); y0 = np.floor(fy).astype(int); ax = fx - x0; ay = fy - y0
    return (px(x0, y0) * (1 - ax) + px(x0 + 1, y0) * ax) * (1 - ay) + (px(x0, y0 + 1) * (1 - ax) + px(x0 + 1, y0 + 1) * ax) * ay
def local25832(x, z):
    lon, lat = inv(np.asarray(x, float), np.asarray(z, float)); return to25832.transform(lon, lat)
def elev(x, z, fine=True):
    """terreinhoogte op lokale coördinaten; Zuid-Tirol waar het kan, anders Terrain Tiles"""
    x = np.asarray(x, float); z = np.asarray(z, float); E, N = local25832(x, z)
    h = bz('dtm', E, N) if fine else np.full(x.shape, np.nan)
    m = np.isnan(h)
    if m.any():
        lon, lat = inv(x[m], z[m]); h[m] = tt(lon, lat)
    return h

# ---------- route over het wegennet ----------
D = json.load(open(raw)); WP = json.load(open(wpf))
W = {'trunk': 1.3, 'primary': 1.0, 'secondary': 1.1, 'tertiary': 1.3, 'residential': 1.4, 'unclassified': 1.5, 'service': 2.5, 'unknown': 2}
G = {}; key = lambda p: (round(p[0], 6), round(p[1], 6)); ename = {}
for r in D['roads']:
    if r['c'] not in W: continue
    for a, b in zip(r['p'], r['p'][1:]):
        A, B = key(a), key(b); d = math.dist(P(*a), P(*b)) * W[r['c']]
        G.setdefault(A, []).append((B, d)); G.setdefault(B, []).append((A, d)); ename[(A, B)] = ename[(B, A)] = r['n']
nodes = list(G)
def snap(lat, lon):
    p = P(lon, lat); return min(nodes, key=lambda n: math.dist(P(*n), p))
def sp(a, b):
    dist = {a: 0}; prev = {}; h = [(0, a)]
    while h:
        d, u = heapq.heappop(h)
        if u == b: break
        if d > dist[u]: continue
        for v, w in G[u]:
            nd = d + w
            if nd < dist.get(v, 1e18): dist[v] = nd; prev[v] = u; heapq.heappush(h, (nd, v))
    path = [b]
    while path[-1] != a: path.append(prev[path[-1]])
    return path[::-1]
route = []
for i in range(len(WP)):
    p = sp(snap(*WP[i]['ll']), snap(*WP[(i + 1) % len(WP)]['ll']))
    route += p if not route else p[1:]
pts = np.array([P(*n) for n in route]); nm_ = [ename.get((route[i], route[i + 1])) for i in range(len(route) - 1)]
seg = np.hypot(*np.diff(pts, axis=0).T); keep = np.concatenate([[True], seg > .01]); pts = pts[keep]; nm_ = [n for n, k in zip(nm_, keep[1:]) if k]
cum = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(pts, axis=0).T))]); ss = np.arange(0, cum[-1], 4.0)  # precies elke 4 m
res = list(zip(np.interp(ss, cum, pts[:, 0]), np.interp(ss, cum, pts[:, 1])))
names = [nm_[min(len(nm_) - 1, int(np.searchsorted(cum, s_, 'right')) - 1)] for s_ in ss]
# keerpunten (heen en terug) iets uit elkaar zodat de lus geen knik van 180° maakt
for _ in range(2): res = [res[0]] + [((res[i - 1][0] + 2 * res[i][0] + res[i + 1][0]) / 4, (res[i - 1][1] + 2 * res[i][1] + res[i + 1][1]) / 4) for i in range(1, len(res) - 1)] + [res[-1]]
N = len(res); R = np.array(res)
print('route', N, 'pt', round(N * 4 / 1000, 1), 'km')

# 2,5 m-tegels langs de weg (DTM en DSM) vooraf ophalen
E, Nn = local25832(R[:, 0], R[:, 1]); keys = set()
for e, n in zip(E, Nn):
    for de in (-700, 0, 700):
        for dn in (-700, 0, 700): keys.add((int((e + de) // T), int((n + dn) // T)))
keys = sorted(keys); print('tegels', len(keys)); prefetch('dtm', keys); prefetch('dsm', keys)
H = elev(R[:, 0], R[:, 1])
# bruggen en tunnels (tools/fetch_flags.py): daar meet het DTM het dal of de berg, dus rechtdoor interpoleren
FL = os.environ.get('FLAGS')
if FL:
    from scipy.spatial import cKDTree
    fp = []
    for sgm in json.load(open(FL)):
        q = np.array([P(*a) for a in sgm['p']])
        for a, b in zip(q, q[1:]):
            L = max(1, int(math.dist(a, b) / 2)); fp += [a + (b - a) * t for t in np.linspace(0, 1, L + 1)]
    if fp:
        dd, _ = cKDTree(np.array(fp)).query(R, k=1); mk = dd < 4
        mk = ndimage.binary_dilation(mk, iterations=3); lab, nl = ndimage.label(mk)
        for k_ in range(1, nl + 1):
            idx = np.nonzero(lab == k_)[0]; a, b = max(0, idx[0] - 1), min(N - 1, idx[-1] + 1)
            H[a:b + 1] = np.linspace(H[a], H[b], b - a + 1)
        print('bruggen/tunnels op de route:', nl)
# wegprofiel: licht gladstrijken (LiDAR meet het asfalt zelf), pieken van bruggen/tunnels afvlakken
SIG = float(os.environ.get('SIG', 10)); k = int(SIG * 3 / 4); w = np.exp(-.5 * (np.arange(-k, k + 1) * 4 / SIG) ** 2); w /= w.sum()
H = np.convolve(np.concatenate([H[-k:], H, H[:k]]), w, 'valid')
MG = float(os.environ.get('MAXG', .16))
for _ in range(300):
    g = np.diff(np.append(H, H[0])); bad = np.abs(g) > MG * 4
    if not bad.any(): break
    for i in np.nonzero(bad)[0]:
        j = (i + 1) % N; m = (H[i] + H[j]) / 2; s = 1 if H[j] > H[i] else -1; H[i] = m - s * MG * 2 * .98; H[j] = m + s * MG * 2 * .98

# ---------- haarspeldbochten ----------
hd = np.arctan2(np.gradient(R[:, 1]), np.gradient(R[:, 0]))
def turn(i, span):  # richtingsverandering over ±span punten
    a, b = hd[max(0, i - span)], hd[min(N - 1, i + span)]; return abs((b - a + math.pi) % (2 * math.pi) - math.pi)
tv = np.array([turn(i, 5) for i in range(N)])  # ±20 m
top = int(np.argmax(H)); hp = []
i = int(os.environ.get('HP_FROM', 400))  # niet in het dorp beginnen (keerpunt)
while i < top - 30:
    if tv[i] > math.radians(115):
        j = i
        while j < top - 30 and tv[j] > math.radians(115): j += 1
        c = i + int(np.argmax(tv[i:j])); hp.append(c); i = j + 6
    else: i += 1
print('haarspeldbochten tot de top:', len(hp))
HPN = int(os.environ.get('HAIRPINS', 48))
if len(hp) > HPN:  # de scherpste houden
    hp = sorted(sorted(hp, key=lambda c: -tv[c])[:HPN])
hairpins = []
for n_, c in enumerate(hp):  # de nummers lopen af naar de top (zoals de stenen paaltjes)
    # paaltje aan de buitenkant van de bocht
    cx, cz = R[c]; a, b = R[max(0, c - 8)], R[min(N - 1, c + 8)]; mx, mz = (a[0] + b[0]) / 2, (a[1] + b[1]) / 2
    dx, dz = cx - mx, cz - mz; L = math.hypot(dx, dz) or 1
    hairpins.append([c, len(hp) - n_, round(dx / L, 3), round(dz / L, 3)])

# ---------- rasters ----------
def b64(a): return base64.b64encode(np.asarray(a, '<u2').tobytes()).decode()  # decimeter, 65535 = geen data
xs, zs = R[:, 0], R[:, 1]
fx0, fz0 = xs.min() - CORR - 50, zs.min() - CORR - 50
fnx, fnz = int((xs.max() + CORR + 50 - fx0) / FS) + 1, int((zs.max() + CORR + 50 - fz0) / FS) + 1
# afstand tot de weg per fijne cel
mask = np.zeros((fnz, fnx), bool)
ii = np.clip(((xs - fx0) / FS).round().astype(int), 0, fnx - 1); jj = np.clip(((zs - fz0) / FS).round().astype(int), 0, fnz - 1); mask[jj, ii] = True
dist = ndimage.distance_transform_edt(~mask) * FS
valid = dist <= CORR
gx, gz = np.meshgrid(fx0 + np.arange(fnx) * FS, fz0 + np.arange(fnz) * FS)
fh = np.full((fnz, fnx), 65535, np.int32)
v = elev(gx[valid], gz[valid]); fh[valid] = np.round(v * 10).astype(np.int32)
print('fijn raster', fnx, fnz, 'geldig', int(valid.sum()))
ax0, az0 = xs.min() - FARM, zs.min() - FARM
anx, anz = int((xs.max() + FARM - ax0) / FAR) + 1, int((zs.max() + FARM - az0) / FAR) + 1
gx2, gz2 = np.meshgrid(ax0 + np.arange(anx) * FAR, az0 + np.arange(anz) * FAR)
# grof raster: gemiddelde van 5x5 punten uit de 2,5 m/terrain tiles zou duur zijn; Terrain Tiles + Zuid-Tirol 12 m volstaan
ah = elev(gx2.ravel(), gz2.ravel(), fine=False).reshape(anz, anx)
# waar Zuid-Tirol data heeft, die nemen (via een grove 10 m-dekking)
E2, N2 = local25832(gx2.ravel(), gz2.ravel())
cov = os.environ.get('BZ10')
if cov:  # Zuid-Tirol 10 m (licht vervaagd tegen aliasing), zacht overvloeiend naar Terrain Tiles waar het ophoudt
    with tifffile.TiffFile(cov) as tf:  # georeferentie uit het bestand zelf (de server kiest de rand)
        tg = {t.code: t.value for t in tf.pages[0].tags.values()}; a10 = tf.asarray().astype(float)
    if 34264 in tg: sx, e0, sy, n1 = tg[34264][0], tg[34264][3], -tg[34264][5], tg[34264][7]
    else: sx, sy = tg[33550][0], tg[33550][1]; e0, n1 = tg[33922][3], tg[33922][4]
    e1, n0 = e0 + sx * a10.shape[1], n1 - sy * a10.shape[0]; bad = a10 < -100
    fill = np.where(bad, np.nanmean(np.where(bad, np.nan, a10)), a10)
    sm = ndimage.gaussian_filter(fill, 2.5); okm = ndimage.gaussian_filter((~bad).astype(float), 2.5) > .999
    cc_ = (E2 - e0) / ((e1 - e0) / a10.shape[1]) - .5; rr_ = (n1 - N2) / ((n1 - n0) / a10.shape[0]) - .5
    vv = ndimage.map_coordinates(sm, [rr_, cc_], order=1, cval=np.nan).reshape(anz, anx)
    val = ndimage.map_coordinates(okm.astype(float), [rr_, cc_], order=0, cval=0).reshape(anz, anx) > .5
    wgt = np.clip(ndimage.distance_transform_edt(val) / 15, 0, 1); print("verschil Zuid-Tirol/Terrain Tiles", np.nanpercentile(np.abs(vv - ah)[val], [50, 95, 99.9]).round(1))
    ah = np.where(val, wgt * np.nan_to_num(vv) + (1 - wgt) * ah, ah)
print('grof raster', anx, anz)

# ---------- bomen op echte boomtoppen (DSM - DTM), dicht bij de weg ----------
trees = []
for (e, n) in keys:
    dtm, dsm = bztile('dtm', e, n), bztile('dsm', e, n); chm = np.nan_to_num(dsm - dtm)
    peaks = (chm == ndimage.maximum_filter(chm, size=3)) & (chm > 4) & (chm < 45)
    yy, xx = np.nonzero(peaks)
    if not len(yy): continue
    EE = e * T + (xx + .5) * 2.5; NN = (n + 1) * T - (yy + .5) * 2.5
    lon, lat = Transformer.from_crs(25832, 4326, always_xy=True).transform(EE, NN)
    lx, lz = P(np.asarray(lon), np.asarray(lat))
    for a, b, h in zip(lx, lz, chm[yy, xx]): trees.append((a, b, h))
trees = np.array(trees); print('boomtoppen', len(trees))
# afstand tot de weg (via fijne cellen), dichtbij alles, verder uitdunnen
ci = np.clip(((trees[:, 0] - fx0) / FS).round().astype(int), 0, fnx - 1); cj = np.clip(((trees[:, 1] - fz0) / FS).round().astype(int), 0, fnz - 1)
td = dist[cj, ci]; rng = np.random.default_rng(7)
keep = (td > 6) & (td < 420) & (rng.random(len(td)) < np.clip(1.3 - td / 300, .12, 1))
trees = trees[keep]; td = td[keep]
TMAX = int(os.environ.get('TMAX', 16000))
o = np.argsort(td + rng.random(len(td)) * 120)[:TMAX]; trees = trees[o]  # dichtst bij de weg eerst
tr = np.round(np.column_stack([trees[:, 0] * 2, trees[:, 1] * 2, trees[:, 2]])).astype(int).ravel().tolist()
print('bomen', len(trees))

# ---------- wegen, gebouwen ----------
near = lambda x, z: dist[min(fnz - 1, max(0, int(round((z - fz0) / FS)))), min(fnx - 1, max(0, int(round((x - fx0) / FS))))]
oroads = []
for r in D['roads']:
    if r['c'] in ('path', 'footway', 'steps', 'bridleway', 'track'): continue
    q = [P(*a) for a in r['p']]
    if min(near(x, z) for x, z in q) > 450: continue
    oroads.append({'c': r['c'], 'p': [[round(a, 1), round(b, 1)] for a, b in q]})
ob = []
for b in D['buildings']:
    q = [P(*a) for a in b['p']]; cx = sum(p[0] for p in q) / len(q); cz = sum(p[1] for p in q) / len(q)
    if near(cx, cz) > 550: continue
    h = b['h'] or (b['f'] * 3.1 if b['f'] else None)
    ob.append({'h': round(h, 1) if h else 0, 'c': b['c'] or '', 'y': round(float(elev([cx], [cz])[0]), 1), 'p': [[round(a, 1), round(c, 1)] for a, c in q[:-1]]})
lu = []
for l in D['landuse']:
    q = [P(*a) for a in l['p']]; cx = sum(p[0] for p in q) / len(q); cz = sum(p[1] for p in q) / len(q)
    if l['c'] in ('stadium', 'pitch') and near(cx, cz) < 400:
        lu.append({'c': l['c'], 'n': l['n'], 'p': [[round(a, 1), round(c, 1)] for a, c in q[:-1]], 'y': round(float(elev([cx], [cz])[0]), 1)})
segs = []
for i, nm in enumerate(names):
    if i == 0 or nm != names[i - 1]: segs.append([i, nm])
wps = [{'n': w_['n'], 'i': int(np.argmin(np.hypot(xs - P(w_['ll'][1], w_['ll'][0])[0], zs - P(w_['ll'][1], w_['ll'][0])[1]) + (0 if not w_.get('back') else (np.arange(N) < top) * 1e6)))} for w_ in WP]
data = {'name': name, 'pts': [[round(x, 1), round(z, 1), round(float(h), 2)] for (x, z), h in zip(res, H)], 'streets': segs, 'cob': [],
        'biome': 'alpen', 'o': [LAT0, LON0], 'ortho': os.environ.get('ORTHO', 'bz'),
        'grid': {'x0': round(fx0, 1), 'z0': round(fz0, 1), 's': FS, 'nx': fnx, 'nz': fnz, 'hb': b64(fh)},
        'far': {'x0': round(ax0, 1), 'z0': round(az0, 1), 's': FAR, 'nx': anx, 'nz': anz, 'hb': b64(np.round(ah * 10))},
        'trees': tr, 'hairpins': hairpins, **({'drawTo': top} if any(w_.get('back') for w_ in WP) else {}), 'roads': oroads, 'buildings': ob, 'landuse': lu, 'wp': wps,
        'credit': 'Kaartdata © OpenStreetMap-bijdragers via Overture Maps · Hoogte: Provincie Bozen-Südtirol (CC0) en Mapzen Terrain Tiles'}
json.dump(data, open(out, 'w'), separators=(',', ':'))
g = np.diff(H) / 4
print(name, 'len', N * 4, 'hoogte', round(H.min()), round(H.max()), 'max%', round(np.abs(np.convolve(g, np.ones(25) / 25, 'valid')).max() * 100, 1),
      'gebouwen', len(ob), 'wegen', len(oroads), 'size', os.path.getsize(out))
