#!/usr/bin/env python3
"""Maakt de textuurbestanden voor de Godot-app (android/tex): sparren-atlas, detailruis, asfalt, gras."""
import numpy as np, math, random, sys
from PIL import Image, ImageDraw, ImageFilter
OUT = sys.argv[1] if len(sys.argv) > 1 else 'android/tex'
rng = np.random.default_rng(7); random.seed(7)

def fbm(n, octaves=6, seed=0):
    r = np.random.default_rng(seed); out = np.zeros((n, n), np.float32); amp = 1; tot = 0
    for o in range(octaves):
        k = 2 ** (o + 2); g = r.random((k, k)).astype(np.float32)
        im = Image.fromarray((g * 255).astype(np.uint8)).resize((n, n), Image.BICUBIC)
        # naadloos: wrap door tile 3x3 en midden
        g3 = np.tile(g, (3, 3)); im = Image.fromarray((g3 * 255).astype(np.uint8)).resize((n * 3, n * 3), Image.BICUBIC)
        a = np.asarray(im, np.float32)[n:2 * n, n:2 * n] / 255
        out += a * amp; tot += amp; amp *= .55
    out /= tot; out = (out - out.min()) / (out.max() - out.min()); return out

# detailruis (R: fijn, G: middel, B: grof)
n = 512
det = np.stack([fbm(n, 7, 1), fbm(n, 5, 2), fbm(n, 4, 3)], -1)
Image.fromarray((det * 255).astype(np.uint8)).save(f'{OUT}/detail.png')

# asfalt: grijs met korrel en vlekken
a = fbm(512, 8, 4) * .5 + fbm(512, 3, 5) * .5
gr = rng.random((512, 512)) ** 6
col = (0.25 + a * .12 + gr * .25)
img = np.stack([col * 1.0, col * .99, col * .97], -1)
Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8)).save(f'{OUT}/asphalt.png')

# sparren-atlas: 4 varianten naast elkaar, elk 256x512, RGBA
W, H = 256, 512
atlas = Image.new('RGBA', (W * 4, H), (0, 0, 0, 0))
for v in range(4):
    im = Image.new('RGBA', (W, H), (0, 0, 0, 0)); dr = ImageDraw.Draw(im)
    cx = W / 2; top = 6; bot = H - 8
    base = [(28, 52, 30), (34, 58, 34), (24, 46, 28), (38, 60, 32)][v]
    # stam
    dr.rectangle([cx - 5, H * .55, cx + 5, bot], fill=(70, 52, 40, 255))
    # takken: van onder naar boven, hangend
    y = bot - 18
    while y > top + 10:
        t = (y - top) / (bot - top)  # 0 top, 1 onder
        half = (8 + 112 * t ** .9) * (0.85 + random.random() * .3)
        for side in (-1, 1):
            L = half * (0.8 + random.random() * .35)
            pts = []
            for k in range(14):
                s = k / 13; x = cx + side * L * s; yy = y + (s ** 1.6) * (10 + 20 * t) - 4 * s
                pts.append((x, yy))
            for k in range(len(pts) - 1):
                w = int(7 - 5 * k / 13 + 3 * t)
                sh = 0.7 + 0.5 * random.random()
                c = tuple(int(min(255, b * sh)) for b in base) + (255,)
                dr.line([pts[k], pts[k + 1]], fill=c, width=max(2, w))
            # naalden: korte streepjes langs de tak
            for k in range(int(L / 2.2)):
                s = random.random(); x = cx + side * L * s; yy = y + (s ** 1.6) * (10 + 20 * t) - 4 * s
                ang = random.uniform(-2.4, -.7) if side > 0 else random.uniform(-2.4, -.7)
                ln = random.uniform(5, 12) * (1 - .5 * s)
                sh = 0.55 + 0.75 * random.random() * (0.6 + 0.4 * (1 - t))
                c = tuple(int(min(255, b * sh * 1.15)) for b in base) + (255,)
                dx = math.cos(ang) * ln * side; dy = -math.sin(ang) * ln * .5 + ln * .6
                dr.line([(x, yy), (x + dx, yy + dy)], fill=c, width=2)
        y -= random.uniform(5, 9) * (0.6 + 0.6 * t)
    # top
    dr.line([(cx, top), (cx, top + 40)], fill=base + (255,), width=4)
    # licht van boven: helderder bovenaan / buitenrand
    a = np.asarray(im).astype(np.float32)
    yy = np.linspace(0, 1, H)[:, None]; xx = np.abs(np.linspace(-1, 1, W))[None, :]
    a[..., :3] *= (1.15 - .35 * yy + .2 * xx)[..., None]
    a[..., 3] = np.where(a[..., 3] > 0, 255, 0)
    im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    atlas.paste(im, (v * W, 0))
# kleur in transparante pixels uitlopen zodat mipmaps geen zwarte randen geven
a = np.asarray(atlas).astype(np.float32); al = a[..., 3:] / 255
blur = np.asarray(Image.fromarray(a[..., :3].astype(np.uint8)).filter(ImageFilter.GaussianBlur(6))).astype(np.float32)
wb = np.asarray(Image.fromarray((al[..., 0] * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(6))).astype(np.float32)[..., None] / 255
fill = blur / np.maximum(wb, 1e-3)
a[..., :3] = a[..., :3] * al + np.clip(fill, 0, 255) * (1 - al)
Image.fromarray(a.astype(np.uint8)).save(f'{OUT}/spruce.png')

# grasspriet-kaart (RGBA) 256x128
im = Image.new('RGBA', (256, 128), (0, 0, 0, 0)); dr = ImageDraw.Draw(im)
for k in range(140):
    x = random.uniform(4, 252); h = random.uniform(40, 124); lean = random.uniform(-18, 18)
    g = random.uniform(.6, 1.1); c = (int(70 * g), int(100 * g), int(40 * g), 255)
    if random.random() < .15: c = (int(120 * g), int(115 * g), int(60 * g), 255)
    dr.line([(x, 128), (x + lean * .5, 128 - h * .6), (x + lean, 128 - h)], fill=c, width=2)
a = np.asarray(im).astype(np.float32); a[..., 3] = np.where(a[..., 3] > 0, 255, 0)
a[..., :3] = np.where(a[..., 3:] > 0, a[..., :3], [60, 85, 35])
Image.fromarray(a.astype(np.uint8)).save(f'{OUT}/grass.png')
print('ok')
