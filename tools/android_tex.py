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

# ---- close-up detail: gras en grind/rots (grijswaarden, gemiddeld ~0.5, naadloos) ----
def seamless_strokes(n, count, seed, lmin, lmax, width):
    r = random.Random(seed); im = Image.new('L', (n, n), 128); dr = ImageDraw.Draw(im)
    for k in range(count):
        x = r.uniform(0, n); y = r.uniform(0, n); l = r.uniform(lmin, lmax); a = r.uniform(-2.6, -0.5)
        v = int(r.uniform(60, 220))
        for ox in (-n, 0, n):
            for oy in (-n, 0, n):
                dr.line([(x + ox, y + oy), (x + ox + math.cos(a) * l, y + oy + math.sin(a) * l)], fill=v, width=width)
    return np.asarray(im, np.float32) / 255
g = seamless_strokes(512, 9000, 21, 6, 18, 2) * .7 + fbm(512, 6, 22) * .3
g = (g - g.mean()) / (g.std() + 1e-6) * .16 + .5
Image.fromarray((np.clip(g, 0, 1) * 255).astype(np.uint8)).save(f'{OUT}/grass_detail.png')
# grind: voronoi-stenen
n = 512; r = np.random.default_rng(23); pts = r.random((900, 2)) * n
yy, xx = np.mgrid[0:n, 0:n]
best = np.full((n, n), 1e9); second = np.full((n, n), 1e9); val = np.zeros((n, n))
shade = r.uniform(.25, .85, len(pts))
for k, (px, py) in enumerate(pts):
    dx = np.minimum(np.abs(xx - px), n - np.abs(xx - px)); dy = np.minimum(np.abs(yy - py), n - np.abs(yy - py))
    d = dx * dx + dy * dy
    m = d < best; second = np.where(m, best, np.minimum(second, d)); val = np.where(m, shade[k], val); best = np.where(m, d, best)
edge = np.clip((np.sqrt(second) - np.sqrt(best)) / 4, 0, 1)
rock = val * (.55 + .45 * edge) + fbm(n, 7, 24) * .25
rock = (rock - rock.mean()) / (rock.std() + 1e-6) * .17 + .5
Image.fromarray((np.clip(rock, 0, 1) * 255).astype(np.uint8)).save(f'{OUT}/rock_detail.png')
# grasspol-kaart: dichter en fijner
im = Image.new('RGBA', (256, 256), (0, 0, 0, 0)); dr = ImageDraw.Draw(im)
for k in range(420):
    x = random.uniform(10, 246); h = random.uniform(70, 250); lean = random.uniform(-40, 40)
    gg = random.uniform(.55, 1.15); c = (int(95 * gg), int(118 * gg), int(55 * gg), 255)
    if random.random() < .22: c = (int(150 * gg), int(140 * gg), int(85 * gg), 255)
    pts_ = [(x + lean * (t ** 1.6), 256 - h * t) for t in np.linspace(0, 1, 8)]
    for j in range(7): dr.line([pts_[j], pts_[j + 1]], fill=c, width=max(1, int(3 - j * .35)))
a = np.asarray(im).astype(np.float32); a[..., 3] = np.where(a[..., 3] > 0, 255, 0)
yy = np.linspace(0, 1, 256)[:, None, None]; a[..., :3] *= (.55 + .55 * (1 - yy))  # onderaan donkerder
a[..., :3] = np.where(a[..., 3:] > 0, a[..., :3], [70, 90, 40])
Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).save(f'{OUT}/grass.png')
print('detail ok')

# ---- natuurstenen muur (breuksteen): kleur + normal map ----
n = 512; r = np.random.default_rng(31)
# rijen stenen met wisselende maat
pts = []; y = 0
while y < n:
    hgt = r.uniform(26, 48); x = r.uniform(0, 30)
    while x < n:
        wdt = r.uniform(36, 80); pts.append((x + wdt / 2, y + hgt / 2, wdt, hgt)); x += wdt + r.uniform(2, 6)
    y += hgt + r.uniform(2, 5)
P_ = np.array(pts); yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
best = np.full((n, n), 1e9, np.float32); second = np.full((n, n), 1e9, np.float32); idx = np.zeros((n, n), np.int32)
for k, (px, py, w_, h_) in enumerate(P_):
    dx = np.minimum(np.abs(xx - px), n - np.abs(xx - px)) / (w_ / 2); dy = np.minimum(np.abs(yy - py), n - np.abs(yy - py)) / (h_ / 2)
    d = np.sqrt(dx * dx * .8 + dy * dy * 1.2)
    m = d < best; second = np.where(m, best, np.minimum(second, d)); idx = np.where(m, k, idx); best = np.where(m, d, best)
gap = np.clip((second - best) * 9, 0, 1)
bump = np.clip(1 - best ** 2 * .5, 0, 1) * gap
tone = r.uniform(.75, 1.15, len(P_))[idx]; hue = r.uniform(-.04, .04, len(P_))[idx]
nz = fbm(n, 7, 32)
base = (.42 + nz * .18) * tone
alb = np.stack([base * (1 + hue + .03), base * (1 + hue * .5), base * (.92 - hue)], -1)
mortar = np.array([.30, .29, .27]) * (.8 + nz[..., None] * .4)
alb = alb * gap[..., None] + mortar * (1 - gap[..., None])
alb *= (.75 + .25 * bump)[..., None]
alb *= (.8 + .4 * np.random.default_rng(33).random((n, n)) ** 1.5)[..., None] * (.85 + .3 * fbm(n, 8, 34))[..., None]
Image.fromarray((np.clip(alb, 0, 1) * 255).astype(np.uint8)).save(f'{OUT}/stonewall.png')
hgt = bump * .8 + nz * .2
gx = (np.roll(hgt, -1, 1) - np.roll(hgt, 1, 1)) * 3; gy = (np.roll(hgt, -1, 0) - np.roll(hgt, 1, 0)) * 3
nm = np.stack([-gx, gy, np.ones_like(gx)], -1); nm /= np.linalg.norm(nm, axis=-1, keepdims=True)
Image.fromarray(((nm * .5 + .5) * 255).astype(np.uint8)).save(f'{OUT}/stonewall_n.png')
print('muur ok')

# ---- loofbomen-atlas: 4 varianten, ronde wollige kruinen ----
W, H = 256, 512
atlas = Image.new('RGBA', (W * 4, H), (0, 0, 0, 0))
for v in range(4):
    im = Image.new('RGBA', (W, H), (0, 0, 0, 0)); dr = ImageDraw.Draw(im)
    cx = W / 2; base = [(52, 74, 32), (60, 82, 36), (46, 66, 30), (66, 84, 40)][v]
    dr.polygon([(cx - 7, H), (cx + 7, H), (cx + 4, H * .45), (cx - 4, H * .45)], fill=(78, 62, 48, 255))
    for k in range(6):  # takken
        a = random.uniform(-1.2, 1.2); dr.line([(cx, H * random.uniform(.5, .7)), (cx + math.sin(a) * 70, H * random.uniform(.3, .45))], fill=(70, 56, 44, 255), width=4)
    crown_top = 10 + v * 6; crown_bot = H * random.uniform(.74, .82)
    for k in range(3400):
        t = random.random(); y = crown_top + (crown_bot - crown_top) * t
        half = math.sqrt(max(0, 1 - (2 * t - 1) ** 2)) ** .7 * (W * .47) * (0.8 + 0.2 * random.random())
        x = cx + random.uniform(-half, half)
        r_ = random.uniform(3, 7)
        light = 0.6 + 0.7 * (1 - t) * 0.6 + 0.35 * (1 - abs(x - cx) / (W * .5)) * 0 + random.uniform(-.15, .2)
        light *= 1.1 if x < cx else 0.9
        c = tuple(int(min(255, b * light)) for b in base) + (255,)
        dr.ellipse([x - r_, y - r_ * .8, x + r_, y + r_ * .8], fill=c)
    a = np.asarray(im).astype(np.float32); a[..., 3] = np.where(a[..., 3] > 0, 255, 0)
    atlas.paste(Image.fromarray(a.astype(np.uint8)), (v * W, 0))
a = np.asarray(atlas).astype(np.float32); al = a[..., 3:] / 255
blur = np.asarray(Image.fromarray(a[..., :3].astype(np.uint8)).filter(ImageFilter.GaussianBlur(6))).astype(np.float32)
wb = np.asarray(Image.fromarray((al[..., 0] * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(6))).astype(np.float32)[..., None] / 255
a[..., :3] = a[..., :3] * al + np.clip(blur / np.maximum(wb, 1e-3), 0, 255) * (1 - al)
Image.fromarray(a.astype(np.uint8)).save(f'{OUT}/broadleaf.png')
print('loof ok')
