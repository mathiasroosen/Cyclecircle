# Genereert PBR-gevel- en wegtexturen (albedo met tintmasker in alfa + normal map) als WebP.
# Alfa = 1: muur, wordt getint door de vertexkleur van het gebouw; alfa = 0: raam, kozijn, dorpel (eigen kleur).
import numpy as np, os, sys
from PIL import Image, ImageFilter
OUT = sys.argv[1] if len(sys.argv) > 1 else 'assets/tex'
os.makedirs(OUT, exist_ok=True)
R = np.random.default_rng(7)

def blur(a, r):
    im = Image.fromarray(np.clip(a * 255, 0, 255).astype(np.uint8)); return np.asarray(im.filter(ImageFilter.GaussianBlur(r))).astype(np.float32) / 255
def noise(h, w, r, amp=1):
    return (blur(R.random((h, w)).astype(np.float32), r) - .5) * amp * (r ** .5) * 2
def normal(H, strength):
    gy, gx = np.gradient(H); n = np.dstack([-gx * strength, gy * strength, np.ones_like(H)])
    n /= np.linalg.norm(n, axis=2, keepdims=True); return ((n * .5 + .5) * 255).astype(np.uint8)
def save(name, A, M, H, strength=6, q=82):
    # masker als alfa 0,5-1: browsers wissen de kleur onder alfa 0
    rgba = np.dstack([np.clip(A, 0, 1), .5 + .5 * np.clip(M, 0, 1)[..., None]]) if M is not None else np.clip(A, 0, 1)
    Image.fromarray((rgba * 255).astype(np.uint8)).save(f'{OUT}/{name}.webp', quality=q, method=6, exact=True)
    Image.fromarray(normal(H, strength)).save(f'{OUT}/{name}_n.webp', quality=80, method=6)

def bricks(h, w, course=10, blen=36, mortar=2, seed_dark=.12):
    A = np.ones((h, w, 3), np.float32); H = np.zeros((h, w), np.float32)
    for r0 in range(0, h, course):
        off = (r0 // course) % 2 * blen // 2
        for c0 in range(-blen, w, blen):
            x0, x1, y0, y1 = max(0, c0 + off), min(w, c0 + off + blen - mortar), r0, min(h, r0 + course - mortar)
            if x1 <= x0: continue
            v = .80 + R.random() * .2; hue = R.random()
            if R.random() < seed_dark: v *= .72
            A[y0:y1, x0:x1] = [v * (1 + .04 * hue), v, v * (1 - .05 * hue)]
            H[y0:y1, x0:x1] = 1 + R.random() * .3
    A *= (1 + noise(h, w, 1.2, .25))[..., None]; H += noise(h, w, 1, .5)
    return A, blur(H, .6)

def plaster(h, w):
    A = np.ones((h, w, 3), np.float32) * .96; A *= (1 + noise(h, w, 6, .12) + noise(h, w, 1, .06))[..., None]
    H = noise(h, w, 1, 1.0) + noise(h, w, 4, 1.5); return A, H

def rect(A, M, H, x0, y0, x1, y1, col=None, m=None, hv=None, add=False):
    y0, y1, x0, x1 = int(y0), int(y1), int(x0), int(x1)
    if col is not None: A[y0:y1, x0:x1] = col
    if m is not None: M[y0:y1, x0:x1] = m
    if hv is not None:
        if add: H[y0:y1, x0:x1] += hv
        else: H[y0:y1, x0:x1] = hv

def glass(A, M, H, x0, y0, x1, y1, panes=(2, 2), frame=(.93, .93, .9), fw=7):
    # glas met hemelreflectie, kozijn, roeden
    x0, y0, x1, y1 = int(x0), int(y0), int(x1), int(y1); h, w = y1 - y0, x1 - x0; yy = np.linspace(0, 1, h)[:, None]; xx = np.linspace(0, 1, w)[None, :]
    g = np.dstack([.36 - .2 * yy + 0 * xx, .46 - .24 * yy + 0 * xx, .56 - .26 * yy + 0 * xx])
    g += (np.clip(1 - np.abs((xx * 1.0 + yy * .9) - .55) * 7, 0, 1) * .12)[..., None]  # schuine glans
    g *= (1 + noise(h, w, 3, .08))[..., None]
    A[int(y0):int(y1), int(x0):int(x1)] = g; M[int(y0):int(y1), int(x0):int(x1)] = 0; H[int(y0):int(y1), int(x0):int(x1)] = -4
    rect(A, M, H, x0 - fw, y0 - fw, x1 + fw, y0, frame, 0, -1.5); rect(A, M, H, x0 - fw, y1, x1 + fw, y1 + fw, frame, 0, -1.5)
    rect(A, M, H, x0 - fw, y0, x0, y1, frame, 0, -1.5); rect(A, M, H, x1, y0, x1 + fw, y1, frame, 0, -1.5)
    for i in range(1, panes[0]): xm = x0 + (x1 - x0) * i / panes[0]; rect(A, M, H, xm - fw / 2, y0, xm + fw / 2, y1, frame, 0, -2)
    for j in range(1, panes[1]): ym = y0 + (y1 - y0) * (.36 if panes[1] == 2 else j / panes[1]); rect(A, M, H, x0, ym - fw / 2, x1, ym + fw / 2, frame, 0, -2)

S = 512  # één travee: 3,2 m breed, 3,1 m hoog
X0, X1, Y0, Y1 = S * .28, S * .72, S * .20, S * .75   # raam (zelfde plaats als de avondverlichting)
BLUE = np.array([.32, .33, .35]); STONE = np.array([.86, .84, .79])

def facade(kind):
    if kind.startswith('brick'): A, H = bricks(S, S)
    else: A, H = plaster(S, S)
    M = np.ones((S, S), np.float32)
    if kind == 'brick1':     # wit kozijn, blauwe hardsteen dorpel en latei
        glass(A, M, H, X0, Y0, X1, Y1, (2, 2))
        rect(A, M, H, X0 - 18, Y0 - 34, X1 + 18, Y0 - 8, BLUE, 0, 1.5)
        rect(A, M, H, X0 - 22, Y1 + 7, X1 + 22, Y1 + 24, BLUE, 0, 2.5)
    elif kind == 'brick2':   # antraciet kozijn, rollaag (strek) boven het raam
        glass(A, M, H, X0, Y0, X1, Y1, (2, 1), frame=(.2, .21, .23), fw=6)
        for x in range(int(X0) - 16, int(X1) + 16, 11): rect(A, M, H, x, Y0 - 36, x + 9, Y0 - 6, None, None, 1.2)
        A[int(Y0) - 36:int(Y0) - 6, int(X0) - 16:int(X1) + 16] *= .88
        rect(A, M, H, X0 - 14, Y1 + 6, X1 + 14, Y1 + 18, (.55, .55, .55), 0, 2)
    elif kind == 'plaster1': # herenhuis: lijstwerk rond het raam, kroonlijst-band
        rect(A, M, H, X0 - 30, Y0 - 30, X1 + 30, Y1 + 18, None, None, 1.2, add=True)
        A[int(Y0) - 30:int(Y1) + 18, int(X0) - 30:int(X1) + 30] *= 1.03
        glass(A, M, H, X0, Y0, X1, Y1, (2, 3))
        rect(A, M, H, X0 - 44, Y0 - 54, X1 + 44, Y0 - 32, None, None, 2.5); A[int(Y0) - 54:int(Y0) - 32, int(X0) - 44:int(X1) + 44] *= .93
        rect(A, M, H, 0, S - 22, S, S - 6, None, None, 2.2); A[S - 22:S - 6] *= .9
        rect(A, M, H, X0 - 36, Y1 + 18, X1 + 36, Y1 + 34, STONE, 0, 3)
    else:                    # plaster2: eenvoudig, wit kozijn, voegen-imitatie in de plint
        glass(A, M, H, X0, Y0 + 10, X1, Y1, (1, 2))
        rect(A, M, H, X0 - 16, Y1 + 6, X1 + 16, Y1 + 20, STONE, 0, 2)
        for y in range(S - 90, S, 30): H[y:y + 2] -= .6; A[y:y + 2] *= .97  # voegen in de plint
    # vuilstrepen onder dorpels, lichte verwering
    A *= (1 - .05 * np.clip(noise(S, S, 18, 1), 0, 1))[..., None]
    save(kind, A, M, blur(H, .7), 5)

for k in ['brick1', 'brick2', 'plaster1', 'plaster2']: facade(k)

# Benedenverdieping woning: 6,4 m breed, 3,2 m hoog (deur links, raam rechts)
def house():
    h, w = 256, 512; A, H = bricks(h, w, 8, 29); M = np.ones((h, w), np.float32)
    rect(A, M, H, 0, h * .88, w, h, BLUE, 0, 1.5)  # hardsteen plint
    dx, dw, dy = w * .14, w * .2, h * .2
    rect(A, M, H, dx - 10, dy - 10, dx + dw + 10, h * .9, STONE, 0, 1)
    rect(A, M, H, dx, dy, dx + dw, h * .9, (.24, .17, .13), 0, -3)
    for py in (dy + 12, dy + (h * .9 - dy) / 2 + 6): rect(A, M, H, dx + 12, py, dx + dw - 12, py + (h * .9 - dy) / 2 - 24, None, None, -4.2); A[int(py):int(py + (h * .9 - dy) / 2 - 24), int(dx + 12):int(dx + dw - 12)] *= .8
    glass(A, M, H, dx + 14, dy + 8, dx + dw - 14, dy + 40, (1, 1), (.24, .17, .13), 4)
    rect(A, M, H, dx + dw - 22, h * .55, dx + dw - 15, h * .58, (.8, .65, .3), 0, 2)
    glass(A, M, H, w * .58, h * .2, w * .88, h * .72, (2, 2))
    rect(A, M, H, w * .58 - 16, h * .72 + 7, w * .88 + 16, h * .72 + 18, BLUE, 0, 2.5)
    save('house', A, M, blur(H, .7), 5)
house()

# Winkelpuien: 4 panden, 12,8 m breed, 3,2 m hoog
SIGNS = [(.13, .21, .31), (.35, .12, .13), (.14, .22, .17), (.23, .23, .23), (.1, .1, .1), (.29, .23, .16), (.42, .42, .4), (.17, .29, .29)]  # ingetogen uithangborden
def shop(lit=False):
    h, w = 256, 1024; A = np.ones((h, w, 3), np.float32) * .9; M = np.zeros((h, w), np.float32); H = noise(h, w, 1, .6); bw = w // 4
    for i in range(4):
        o = i * bw; c = np.array(SIGNS[(i * 3 + 1) % len(SIGNS)])
        pc = [(.9, .88, .84), (.3, .31, .33), (.62, .6, .57), (.16, .2, .25)][i % 4]
        rect(A, M, H, o, 0, o + bw, h, pc, 0, 0)
        rect(A, M, H, o + 8, h * .05, o + bw - 8, h * .2, c, 0, 2)
        # letters: onregelmatige blokjes in crème of goud, van ver leesbaar als een naam
        lc = (.95, .92, .84) if i % 2 else (.86, .73, .4); n = 6 + int(R.random() * 5); lw = (bw * .62) / n; px = o + bw * .19
        for k in range(n):
            if R.random() < .12: px += lw; continue
            tall = R.random() < .25
            rect(A, M, H, px + lw * .12, h * (.085 if tall else .1), px + lw * .84, h * .165, lc, 0, 2.5); px += lw
        gx0, gy0, gx1, gy1 = o + 16, h * .27, o + bw - 16, h * .93
        glass(A, M, H, gx0, gy0, gx1, gy1, (3, 1), frame=(.22, .23, .25), fw=6)
        # etalage: wat vormen achter het glas
        for k in range(5):
            x = gx0 + 20 + k * (gx1 - gx0 - 40) / 5; hh = 20 + R.random() * 50
            rect(A, M, H, x, gy1 - 12 - hh, x + 22, gy1 - 12, np.array(SIGNS[(k + i) % 8]) * .35 + R.random() * .25 + .12, 0, None)
        rect(A, M, H, o + bw * .62, gy0, o + bw * .62 + 6, gy1, (.22, .23, .25), 0, -1)
        # luifel-schaduw
        A[int(h * .21):int(h * .27), o:o + bw] *= .55
    save('shop', A, M, blur(H, .7), 5)
shop()

# Natuursteen (kerken, belfort)
def stone():
    A = np.ones((S, S, 3), np.float32); H = np.zeros((S, S), np.float32); ch = 40
    for r0 in range(0, S, ch):
        off = R.integers(0, 60); x = -off
        while x < S:
            L = int(50 + R.random() * 70); v = .84 + R.random() * .14; t = R.random()
            x0, x1 = max(0, x), min(S, x + L - 3); A[r0:r0 + ch - 3, x0:x1] = [v * (1 + .03 * t), v * (1 + .01 * t), v * (1 - .03 * t)]
            if x1 > x0: H[r0:r0 + ch - 3, x0:x1] = 1 + noise(min(S, r0 + ch - 3) - r0, x1 - x0, 3, .8)
            x += L
    A *= (1 + noise(S, S, 1.2, .15) + noise(S, S, 10, .15))[..., None]
    save('stone', A, np.ones((S, S), np.float32), blur(H, .8), 4)
stone()

# Dakpannen (getint per dak)
def roof():
    A = np.ones((S, S, 3), np.float32); H = np.zeros((S, S), np.float32); th, tw = 32, 40
    yy = np.arange(S)[:, None] % th / th; xx = np.arange(S)[None, :]
    for r0 in range(0, S, th):
        off = (r0 // th) % 2 * tw // 2
        for c0 in range(-tw, S, tw):
            v = .78 + R.random() * .22; x0, x1 = max(0, c0 + off), min(S, c0 + off + tw)
            if x1 <= x0: continue
            A[r0:r0 + th, x0:x1] = v
            u = (np.arange(x0, x1) - (c0 + off)) / tw
            H[r0:r0 + th, x0:x1] = (np.sin(u * np.pi)[None, :] * .8 + np.linspace(1.6, 0, th)[:, None])
    A[(np.arange(S) % th) < 3] *= .55
    A *= (1 + noise(S, S, 1, .1) + noise(S, S, 16, .2))[..., None]
    save('roof', A, np.ones((S, S), np.float32), blur(H, .8), 7)
roof()

# Kasseien (eigen kleur)
def cobbles():
    A = np.ones((S, S, 3), np.float32) * np.array([.22, .21, .19]); H = np.zeros((S, S), np.float32) - 1
    sw, sh = 42, 32; Y, X = np.mgrid[0:S, 0:S]
    for row in range(-1, S // sh + 1):
        for c in range(-1, S // sw + 1):
            cx = c * sw + (sw / 2 if row % 2 else 0) + sw / 2 + (R.random() - .5) * 5; cy = row * sh + sh / 2 + (R.random() - .5) * 3
            for ox in (-S, 0, S):
                for oy in (-S, 0, S):
                    d = ((X - cx - ox) / (sw / 2 - 2.5)) ** 2 + ((Y - cy - oy) / (sh / 2 - 2.5)) ** 2; m = d < 1
                    if not m.any(): continue
                    l = .42 + R.random() * .22; t = R.random()
                    A[m] = [l + .05 * t, l + .02, l - .04 * t]; H[m] = np.sqrt(1 - d[m]) * 2.2
    A *= (1 + noise(S, S, 1, .3))[..., None]
    save('cobble', A, None, blur(H, 1), 6)
cobbles()

# Asfalt: alleen een normal map (korrel), de kleur en lijnen komen uit het canvas
def asphalt():
    h, w = 1024, 256; H = noise(h, w, .7, 2.5) + noise(h, w, 2.5, 1.2)
    Image.fromarray(normal(H, 3)).save(f'{OUT}/asphalt_n.webp', quality=80, method=6)
asphalt()
print('ok', sorted(os.listdir(OUT)))

# Bladertextuur voor boomkruinen: dichte trossen blaadjes; achtergrond alfa 0,5 (wordt weggesneden) met donkere kleur
def leaves():
    from PIL import ImageDraw
    n = 256; im = Image.new('RGBA', (n, n), (95, 105, 90, 128)); d = ImageDraw.Draw(im)
    for k in range(1400):
        x, y = R.random() * n, R.random() * n
        if (x - n / 2) ** 2 + (y - n / 2) ** 2 > (n * .5) ** 2 * (.75 + .25 * R.random()): continue
        sh = .55 + R.random() * .45; L = 5 + R.random() * 6; a = R.random() * 6.28; w = L * .45
        c = (int(215 * sh), int(235 * sh), int(200 * sh), 255)
        pts = [(x + np.cos(a + t) * (L if t in (0, 3.14159) else w), y + np.sin(a + t) * (L if t in (0, 3.14159) else w)) for t in (0, 1.5708, 3.14159, 4.7124)]
        d.polygon(pts, fill=c)
    im.save(f'{OUT}/leaves.webp', quality=85, method=6, exact=True)
leaves()
