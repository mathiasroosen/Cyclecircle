"""Fotoscan (Gaussian splats) voorbereiden uit open Mapillary-foto's: zo is de Stelvio-test gemaakt.

Stappen (werkmap W, wereld stelvio.json, punten idx0..idx1 van de route):
  python splat_prep.py fetch  W "lon0,lat0,lon1,lat1" seq1,seq2   # metadata + foto's (thumb_2048), dashcam-rand eraf
  python splat_prep.py pairs  W stelvio.json idx0 idx1           # paren < 30 m + geo.txt (oost, noord, hoogte weg + 1,3 m)
  colmap feature_extractor --database_path W/db.db --image_path W/images --ImageReader.single_camera_per_folder 1 \
      --ImageReader.camera_model OPENCV --SiftExtraction.use_gpu 0 --SiftExtraction.max_num_features 6000
  colmap matches_importer --database_path W/db.db --match_list_path W/pairs.txt --match_type pairs --SiftMatching.use_gpu 0
  python splat_prep.py lens   W 0.57 -0.28 0.06                  # lens uit Mapillary (f / breedte, k1, k2); zonder dit faalt COLMAP
  colmap mapper --database_path W/db.db --image_path W/images --output_path W/sparse --Mapper.multiple_models 0 \
      --Mapper.ba_refine_principal_point 0 --Mapper.init_min_tri_angle 4
  colmap model_converter --input_path W/sparse/0 --output_path W/txt --output_type TXT
  python splat_prep.py align  W                                 # RANSAC-gelijkvormigheid camera's -> kaart: W/sim.json
  colmap image_undistorter --image_path W/images --input_path W/sparse/0 --output_path W/und   (bins naar und/sparse/0)
  python splat_prep.py road   W stelvio.json idx0 idx1           # wegdek als startpunten (fotos geven er te weinig)
  opensplat W/und -n 4000 -d 2 --loss-thresh 0.03 --sh-degree 1 -o splat.ply   (CPU)  of tools/splat_gpu.ipynb (GPU)
  python splat2spz.py splat.ply W/sim.json stelvio.json idx0 idx1 ../assets/splats/naam.spz 70
  python splat_prep.py fit    W stelvio.json idx0 idx1 ../assets/splats/naam.spz.json   # scan op de rijstrook leggen

Mapillary-token: dezelfde als in js/state.js. Hosts: graph.mapillary.com en scontent-*.fbcdn.net.
"""
import json
import math
import os
import sqlite3
import sys
import urllib.request

import numpy as np

TOKEN = 'MLY%7C30546098788310060%7C052677a8d2550643412df88677689194'
FIELDS = 'id,captured_at,sequence,width,height,computed_geometry,camera_parameters,thumb_2048_url,creator'


def fetch(W, bbox, seqs):
    from PIL import Image
    os.makedirs(W, exist_ok=True)
    u = f'https://graph.mapillary.com/images?access_token={TOKEN}&fields={FIELDS}&bbox={bbox}&limit=2000'
    data = [x for x in json.load(urllib.request.urlopen(u, timeout=60))['data'] if x['sequence'] in seqs.split(',')]
    json.dump(data, open(f'{W}/meta.json', 'w'))
    for x in data:
        sub = 'abcdefgh'[seqs.split(',').index(x['sequence'])]
        os.makedirs(f'{W}/images/{sub}', exist_ok=True)
        f = f'{W}/images/{sub}/{x["id"]}.jpg'
        if os.path.exists(f):
            continue
        raw = f'{W}/raw_{x["id"]}.jpg'
        open(raw, 'wb').write(urllib.request.urlopen(x['thumb_2048_url'], timeout=60).read())
        # 70mai-dashcam: onderaan dashboard en tekst; 2048x1008 houden en naar 1280 breed
        Image.open(raw).crop((0, 0, 2048, 1008)).resize((1280, 630), Image.LANCZOS).save(f, quality=93)
        os.remove(raw)
    print(len(data), 'foto\'s')


def pairs(W, cityf, i0, i1):
    S = json.load(open(cityf))
    o, p = S['o'], S['pts'][int(i0) - 50:int(i1) + 50]
    KX = 111320 * math.cos(math.radians(o[0]))
    meta = {x['id']: x for x in json.load(open(f'{W}/meta.json'))}
    pos = {}
    for sub in sorted(os.listdir(f'{W}/images')):
        for fn in os.listdir(f'{W}/images/{sub}'):
            lon, lat = meta[fn[:-4]]['computed_geometry']['coordinates']
            e, n = (lon - o[1]) * KX, (lat - o[0]) * 111320
            q = min(p, key=lambda r: (r[0] - e) ** 2 + (r[1] + n) ** 2)  # json: [x, z=-noord, hoogte]
            pos[f'{sub}/{fn}'] = (e, n, q[2] + 1.3)  # computed_altitude van Mapillary is onbruikbaar
    names = sorted(pos)
    pr = [(a, b) for i, a in enumerate(names) for b in names[i + 1:] if math.dist(pos[a][:2], pos[b][:2]) < 30]
    open(f'{W}/pairs.txt', 'w').write('\n'.join(f'{a} {b}' for a, b in pr))
    open(f'{W}/geo.txt', 'w').write('\n'.join(f'{n} {v[0]:.3f} {v[1]:.3f} {v[2]:.3f}' for n, v in pos.items()))
    print(len(names), 'foto\'s', len(pr), 'paren')


def lens(W, f, k1, k2):
    c = sqlite3.connect(f'{W}/db.db')
    w, h = c.execute('select width, height from cameras').fetchone()
    prm = np.array([float(f) * w, w / 2, h / 2, float(k1), float(k2)], dtype=np.float64)
    c.execute('update cameras set model=3, params=?, prior_focal_length=1', (prm.tobytes(),))
    c.commit()


def qrot(q):
    w, x, y, z = q
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                     [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                     [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


def umeyama(A, B):
    ma, mb = A.mean(0), B.mean(0)
    a, b = A - ma, B - mb
    U, S, Vt = np.linalg.svd(b.T @ a / len(A))
    D = np.eye(3)
    D[2, 2] = np.sign(np.linalg.det(U @ Vt))
    R = U @ D @ Vt
    s = (S * np.diag(D)).sum() / ((a ** 2).sum() / len(A))
    return s, R, mb - s * R @ ma


def align(W):
    L = [l for l in open(f'{W}/txt/images.txt') if not l.startswith('#')]
    C = {}
    for i in range(0, len(L), 2):
        p = L[i].split()
        if len(p) >= 10:
            R = qrot(list(map(float, p[1:5])))
            C[p[9]] = -R.T @ np.array(list(map(float, p[5:8])))
    geo = {l.split()[0]: np.array(list(map(float, l.split()[1:]))) for l in open(f'{W}/geo.txt')}
    names = [n for n in C if n in geo]
    A, B = np.array([C[n] for n in names]), np.array([geo[n] for n in names])
    rng, best = np.random.default_rng(0), None
    for _ in range(2000):
        idx = rng.choice(len(A), 4, replace=False)
        s, R, t = umeyama(A[idx], B[idx])
        inl = np.linalg.norm((s * (R @ A.T)).T + t - B, axis=1) < 2.5
        if best is None or inl.sum() > best.sum():
            best = inl
    s, R, t = umeyama(A[best], B[best])
    e = np.linalg.norm((s * (R @ A.T)).T + t - B, axis=1)
    print(f'{best.sum()}/{len(A)} camera\'s, schaal {s:.3f}, mediane afwijking {np.median(e):.2f} m')
    json.dump({'s': s, 'R': R.tolist(), 't': t.tolist()}, open(f'{W}/sim.json', 'w'))


def road(W, cityf, i0, i1):
    """Wegdek (9 m breed, elke 0,3 m) als extra startpunten in und/sparse/0 (via TXT)."""
    import subprocess
    p = np.array(json.load(open(cityf))['pts'][int(i0) - 10:int(i1) + 10], float)
    sim = json.load(open(f'{W}/sim.json'))
    s, R, t = sim['s'], np.array(sim['R']), np.array(sim['t'])
    seg = []
    for a, b in zip(p[:-1], p[1:]):
        n = max(1, int(np.hypot(*(b[:2] - a[:2])) / 0.4))
        seg += [a + (b - a) * k / n for k in range(n)]
    seg = np.array(seg)
    d = np.gradient(seg[:, :2], axis=0)
    d /= np.linalg.norm(d, axis=1, keepdims=True)
    nrm = np.stack([-d[:, 1], d[:, 0]], 1)
    pts = np.vstack([np.stack([(seg[:, :2] + nrm * off)[:, 0], -(seg[:, :2] + nrm * off)[:, 1], seg[:, 2] + .02], 1)
                     for off in np.arange(-4.5, 4.51, .3)])  # oost, noord, hoogte
    col = (R.T @ (pts - t).T).T / s
    os.makedirs(f'{W}/undtxt', exist_ok=True)
    subprocess.run(['colmap', 'model_converter', '--input_path', f'{W}/und/sparse/0', '--output_path', f'{W}/undtxt', '--output_type', 'TXT'], check=True)
    lines = [l for l in open(f'{W}/undtxt/points3D.txt').read().split('\n') if l and not l.startswith('#')]
    mx = max(int(l.split()[0]) for l in lines)
    lines += [f'{mx + 1 + i} {c[0]:.5f} {c[1]:.5f} {c[2]:.5f} 105 104 100 1.0' for i, c in enumerate(col)]
    open(f'{W}/undtxt/points3D.txt', 'w').write('\n'.join(lines) + '\n')
    subprocess.run(['colmap', 'model_converter', '--input_path', f'{W}/undtxt', '--output_path', f'{W}/und/sparse/0', '--output_type', 'BIN'], check=True)
    print(len(col), 'wegpunten')


def fit(W, cityf, i0, i1, sidecar, rigid='1'):
    """Legt de scan op de rijstrook van de app: ICP van de camerabaan (in app-assen) naar de weg + 1,6 m rechts + 1,35 m hoog.
    Schrijft 'fix' (s, R, t) in het .spz.json-bijbestand; js/splats.js past dat toe."""
    sim = json.load(open(f'{W}/sim.json'))
    s0, R0, t0 = sim['s'], np.array(sim['R']), np.array(sim['t'])
    P = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], float)
    L = [l for l in open(f'{W}/txt/images.txt') if not l.startswith('#')]
    cams = []
    for i in range(0, len(L), 2):
        p = L[i].split()
        if len(p) >= 10:
            R = qrot(list(map(float, p[1:5])))
            cams.append((p[9], P @ (s0 * R0 @ (-R.T @ np.array(list(map(float, p[5:8]))))) + P @ t0))
    meta = {x['id']: x['captured_at'] for x in json.load(open(f'{W}/meta.json'))}
    cams.sort(key=lambda c: meta[c[0].split('/')[1][:-4]])
    C = np.array([c[1] for c in cams])
    pt = np.array(json.load(open(cityf))['pts'][int(i0):int(i1)], float)
    road = np.stack([pt[:, 0], pt[:, 2], pt[:, 1]], 1)
    seg, tan = [], []
    for a, b in zip(road[:-1], road[1:]):
        n = max(1, int(np.linalg.norm(b - a) / .25))
        seg += [a + (b - a) * k / n for k in range(n)]
        tan += [(b - a) / np.linalg.norm(b - a)] * n
    seg, tan = np.array(seg), np.array(tan)
    s, R, t, up = 1.0, np.eye(3), np.zeros(3), np.array([0, 1., 0])
    for _ in range(60):
        X = (s * (R @ C.T)).T + t
        j = np.linalg.norm(X[:, None] - seg[None], axis=2).argmin(1)
        sign = np.sign((np.gradient(X, axis=0) * tan[j]).sum(1)) + (np.gradient(X, axis=0) * tan[j]).sum(1) * 0
        sign[sign == 0] = 1
        right = np.cross(tan[j] * sign[:, None], up)
        right /= np.linalg.norm(right, axis=1, keepdims=True)
        T = seg[j] + right * 1.6 + up * 1.35
        e = np.linalg.norm(X - T, axis=1)
        w = e < np.percentile(e, 85)
        s, R, t = umeyama(C[w], T[w])
        if rigid == '1':  # schaal van de GPS-uitlijning houden: anders krimpt de scan in bochten en lijken fietsers te groot
            s, mc, mt = 1.0, C[w].mean(0), T[w].mean(0)
            t = mt - R @ mc
    print(f'mediane afwijking {np.median(e):.2f} m, schaal {s:.3f}')
    j2 = json.load(open(sidecar))
    j2['fix'] = {'s': s, 'R': R.tolist(), 't': t.tolist()}
    json.dump(j2, open(sidecar, 'w'))


if __name__ == '__main__':
    {'fetch': fetch, 'pairs': pairs, 'lens': lens, 'align': align, 'road': road, 'fit': fit}[sys.argv[1]](*sys.argv[2:])
