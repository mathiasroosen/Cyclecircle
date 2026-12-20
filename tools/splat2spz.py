"""OpenSplat/3DGS .ply -> .spz (v2) in het assenstelsel van de app.

Gebruik: python splat2spz.py splat.ply sim.json stelvio.json idx0 idx1 out.spz [corridor_m]
- sim.json: gelijkvormigheid COLMAP -> (oost, noord, hoogte) in meters t.o.v. d.o (uit tools/splat_align.py)
- de app gebruikt x = oost, y = hoogte, z = -noord
- houdt alleen splats binnen corridor_m van de weg (punten idx0..idx1) en gooit bijna doorzichtige weg
- sferische harmonischen tot graad 1 (meegedraaid), dat houdt het bestand klein
"""
import gzip
import os
import json
import struct
import sys

import numpy as np


def read_ply(path):
    with open(path, 'rb') as f:
        n, props = 0, []
        while True:
            line = f.readline().decode().strip()
            if line.startswith('element vertex'):
                n = int(line.split()[-1])
            elif line.startswith('property'):
                props.append(line.split()[-1])
            elif line == 'end_header':
                break
        data = np.frombuffer(f.read(n * 4 * len(props)), dtype='<f4').reshape(n, len(props))
    return {p: data[:, i] for i, p in enumerate(props)}


def qmul(a, b):  # (w,x,y,z)
    w1, x1, y1, z1 = a.T
    w2, x2, y2, z2 = b.T
    return np.stack([w1 * w2 - x1 * x2 - y1 * y2 - z1 * z2, w1 * x2 + x1 * w2 + y1 * z2 - z1 * y2,
                     w1 * y2 - x1 * z2 + y1 * w2 + z1 * x2, w1 * z2 + x1 * y2 - y1 * x2 + z1 * w2], 1)


def mat2q(m):
    t = np.trace(m)
    w = np.sqrt(max(0, 1 + t)) / 2
    x = np.copysign(np.sqrt(max(0, 1 + m[0, 0] - m[1, 1] - m[2, 2])) / 2, m[2, 1] - m[1, 2])
    y = np.copysign(np.sqrt(max(0, 1 - m[0, 0] + m[1, 1] - m[2, 2])) / 2, m[0, 2] - m[2, 0])
    z = np.copysign(np.sqrt(max(0, 1 - m[0, 0] - m[1, 1] + m[2, 2])) / 2, m[1, 0] - m[0, 1])
    return np.array([w, x, y, z])


def main():
    ply, simf, cityf, i0, i1, out = sys.argv[1:7]
    corr = float(sys.argv[7]) if len(sys.argv) > 7 else 70
    v = read_ply(ply)
    sim = json.load(open(simf))
    s, R, t = sim['s'], np.array(sim['R']), np.array(sim['t'])
    P = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], float)  # (O, N, H) -> (x, y, z) van de app
    M = P @ R
    pos = np.stack([v['x'], v['y'], v['z']], 1).astype(np.float64)
    pos = (s * (M @ pos.T)).T + P @ t
    # alleen rond de weg
    pts = np.array(json.load(open(cityf))['pts'][int(i0):int(i1)])
    road = np.stack([pts[:, 0], pts[:, 2], pts[:, 1]], 1)  # json: [x, z, hoogte]
    keep = np.zeros(len(pos), bool)
    for k in range(0, len(pos), 200000):
        d = np.linalg.norm(pos[k:k + 200000, None, [0, 2]] - road[None, :, [0, 2]], axis=2).min(1)
        hz = pos[k:k + 200000, 1] - road[np.linalg.norm(pos[k:k + 200000, None, [0, 2]] - road[None, :, [0, 2]], axis=2).argmin(1), 1]
        keep[k:k + 200000] = (d < corr) & (hz > -25) & (hz < 60)
    alpha = 1 / (1 + np.exp(-v['opacity']))
    logs = np.stack([v['scale_0'], v['scale_1'], v['scale_2']], 1) + np.log(s)
    keep &= alpha > 0.006
    keep &= logs.max(1) < np.log(40)  # geen reuzenvlekken
    print('houd', keep.sum(), 'van', len(pos))
    pos, alpha, logs = pos[keep], alpha[keep], logs[keep]
    q = np.stack([v['rot_0'], v['rot_1'], v['rot_2'], v['rot_3']], 1)[keep].astype(np.float64)
    q /= np.linalg.norm(q, axis=1, keepdims=True)
    q = qmul(np.repeat(mat2q(M)[None], len(q), 0), q)
    q[q[:, 0] < 0] *= -1
    dc = np.stack([v['f_dc_0'], v['f_dc_1'], v['f_dc_2']], 1)[keep]
    rest = [k for k in v if k.startswith('f_rest_')]
    nco = len(rest) // 3
    sh1 = None
    if nco >= 3 and not os.environ.get("NOSH"):
        fr = np.stack([v['f_rest_%d' % i] for i in range(len(rest))], 1)[keep].reshape(-1, 3, nco)  # kanaal, coef
        f = fr[:, :, :3]  # graad 1
        vec = np.stack([-f[..., 2], -f[..., 0], f[..., 1]], -1)  # als (x, y, z)
        vec = vec @ M.T
        sh1 = np.stack([-vec[..., 1], vec[..., 2], -vec[..., 0]], -1)  # terug naar (f0, f1, f2)
        sh1 = sh1.transpose(0, 2, 1)  # punt, coef, kanaal
    n = len(pos)
    fb = 12
    c = np.round(pos.mean(0))  # SPZ-posities passen maar in +-2048 m: rond een eigen middelpunt bewaren
    pos = pos - c
    # SPZ v2
    head = struct.pack('<IIIBBBB', 0x5053474e, 2, n, 1 if sh1 is not None else 0, fb, 0, 0)
    fx = np.clip(np.round(pos * (1 << fb)), -(1 << 23), (1 << 23) - 1).astype(np.int32)
    b = fx.astype('<i4').view(np.uint8).reshape(n, 3, 4)[:, :, :3].reshape(-1)
    al = np.clip(np.round(alpha * 255), 0, 255).astype(np.uint8)
    col = np.clip(np.round((dc * 0.15 + 0.5) * 255), 0, 255).astype(np.uint8).reshape(-1)
    sc = np.clip(np.round((logs + 10) * 16), 0, 255).astype(np.uint8).reshape(-1)
    rot = np.clip(np.round(q[:, 1:] * 127.5 + 127.5), 0, 255).astype(np.uint8).reshape(-1)
    parts = [head, b.tobytes(), al.tobytes(), col.tobytes(), sc.tobytes(), rot.tobytes()]
    if sh1 is not None:
        shq = np.clip(np.round(sh1 * 128 + 128), 0, 255).astype(np.uint8)
        shq = (np.clip(((shq.astype(int) + 4) // 8) * 8, 0, 255)).astype(np.uint8)  # 5 bits, zoals spz
        parts.append(shq.reshape(-1).tobytes())
    with gzip.open(out, 'wb', compresslevel=9) as g:
        g.write(b''.join(parts))
    json.dump({'translate': c.tolist(), 'splats': int(n)}, open(out + '.json', 'w'))
    print('splats', n, 'midden', c, 'bestand', out)


if __name__ == '__main__':
    main()
