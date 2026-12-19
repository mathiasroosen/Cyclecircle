#!/usr/bin/env python3
"""Stadiongeluid voor de Android-app (Stayen), gesynthetiseerd zoals js/stayen.js: geroezemoes van
formant-stemmen, "Ka-na-ries" met trommels, gejuich bij een goal en een zucht bij een tegendoelpunt.
Gebruik: python3 tools/android_snd.py android/snd"""
import sys, os, wave
import numpy as np
from scipy.signal import lfilter, fftconvolve

SR = 22050
OUT = sys.argv[1] if len(sys.argv) > 1 else 'android/snd'
os.makedirs(OUT, exist_ok=True)
rng = np.random.default_rng(5)
VOW = {'a': (750, 1200), 'e': (500, 1800), 'i': (300, 2300), 'o': (450, 850), 'u': (330, 900), 'ie': (300, 2400), 'oo': (420, 780)}


def reson(x, f, bw):
    r = np.exp(-np.pi * bw / SR); th = 2 * np.pi * f / SR
    return lfilter([1 - r], [1, -2 * r * np.cos(th), r * r], x)


def pulses(n, f0, jit=0.01):
    f = f0 * (1 + jit * np.cumsum(rng.normal(0, 1, n)) / np.sqrt(np.arange(1, n + 1)))
    ph = np.cumsum(f / SR) % 1.0
    return (ph - 0.5) * 2 - np.concatenate([[0], np.diff(ph) < 0]) * 0  # zaagtand


def vowel(n, f0, v, jit=0.01, breath=0.15):
    src = pulses(n, f0, jit) + rng.normal(0, breath, n)
    f1, f2 = VOW[v]
    y = reson(src, f1, 90) * 1.0 + reson(src, f2, 120) * 0.5 + reson(src, 2800, 200) * 0.2
    return y


def env(n, a=0.02, r=0.05):
    e = np.ones(n); na, nr = min(n, int(a * SR)), min(n, int(r * SR))
    if na: e[:na] = np.linspace(0, 1, na)
    if nr: e[-nr:] *= np.linspace(1, 0, nr)
    return e


def babble(secs, voices=46):
    n = int(secs * SR); out = np.zeros(n)
    for _ in range(voices):
        f0 = rng.choice([rng.uniform(95, 150), rng.uniform(170, 260)]); t = int(rng.uniform(0, 0.5) * SR); g = rng.uniform(0.4, 1.0)
        while t < n:
            if rng.random() < 0.25:
                t += int(rng.uniform(0.2, 0.9) * SR); continue
            L = int(rng.uniform(0.1, 0.28) * SR); L = min(L, n - t)
            if L < 200: break
            out[t:t + L] += vowel(L, f0 * rng.uniform(0.9, 1.15), rng.choice(list(VOW)), 0.02) * env(L) * g
            t += L
    return out


def clap():
    L = int(0.03 * SR); x = rng.normal(0, 1, L) * np.exp(-np.linspace(0, 8, L))
    return reson(x, rng.uniform(900, 1600), 900)


def drum(L=0.35, f=70):
    n = int(L * SR); t = np.arange(n) / SR
    return np.sin(2 * np.pi * f * t * (1 + 0.6 * np.exp(-t * 30))) * np.exp(-t * 9) + rng.normal(0, .3, n) * np.exp(-t * 60)


def room(x, secs=1.3, wet=0.35):
    n = int(secs * SR); ir = rng.normal(0, 1, n) * np.exp(-np.linspace(0, 7, n)); ir[0] = 0
    y = fftconvolve(x, ir)[:len(x)]
    y *= np.std(x) / (np.std(y) + 1e-9)
    return x * (1 - wet) + y * wet


def save(name, x, loop=False, gain=0.8):
    if loop:  # naad wegwerken: einde over begin heen laten lopen
        k = int(0.5 * SR); x = x.copy(); x[:k] = x[:k] * np.linspace(0, 1, k) + x[-k:] * np.linspace(1, 0, k); x = x[:-k]
    x = x / (np.max(np.abs(x)) + 1e-9) * gain
    with wave.open(f'{OUT}/{name}.wav', 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((x * 32767).astype('<i2').tobytes())
    print(name, round(len(x) / SR, 1), 's')


# geroezemoes met wat geklap
crowd = babble(8.5)
for _ in range(34):
    t = int(rng.uniform(0, 8) * SR); c = clap(); crowd[t:t + len(c)] += c * 3
crowd = room(crowd)
crowd += lfilter([1], [1, -0.995], rng.normal(0, 0.02, len(crowd))) * 0.4  # gerommel
save('crowd', crowd, loop=True, gain=0.7)

# Ka-na-ries x3 met trommels
beat = 0.42; syl = [('k', 'a', 0.0, 1.0), ('n', 'a', beat, 1.0), ('r', 'ie', 2 * beat, 0.84)]
phrase = 4 * beat; n = int((3 * phrase + 1.0) * SR); ch = np.zeros(n)
for v in range(30):
    f0 = rng.choice([rng.uniform(110, 140), rng.uniform(200, 250)]); g = rng.uniform(0.5, 1)
    for rep in range(3):
        for cons, vw, st_, ratio in syl:
            t = int((0.1 + rep * phrase + st_ + rng.normal(0, 0.025)) * SR); L = int((beat * (1.6 if vw == 'ie' else 0.85)) * SR)
            if cons == 'k':
                b = int(0.025 * SR); ch[t:t + b] += reson(rng.normal(0, 1, b), 2500, 1500) * 0.6 * g; t += b
            y = vowel(L, f0 * ratio, vw, 0.008, 0.08) * env(L, 0.02, 0.12)
            if cons == 'n': y[:int(0.05 * SR)] *= np.linspace(0.2, 1, int(0.05 * SR))
            ch[t:t + L] += y * g
            if vw == 'ie':
                s = int(0.12 * SR); ch[t + L:t + L + s] += reson(rng.normal(0, 1, s), 5000, 3000) * env(s) * 0.5 * g
for rep in range(3):
    for k in range(4):
        d = drum(); t = int((0.1 + rep * phrase + k * beat) * SR); ch[t:t + len(d)] += d * (14 if k < 3 else 9)
save('chant', room(ch, wet=0.4), gain=0.85)

# goal: aanzwellend gejuich
gl = babble(5.5, 60) * 1.0
n = len(gl); t = np.arange(n) / SR
roar = reson(rng.normal(0, 1, n), 900, 1400) * 6 + reson(rng.normal(0, 1, n), 2200, 1800) * 3
gl = (gl + roar) * np.minimum(1, t / 0.35) * np.exp(-np.maximum(0, t - 1.6) * 0.7)
save('goal', room(gl), gain=0.95)

# tegendoelpunt: dalende "oooh"
n = int(2.2 * SR); gr = np.zeros(n); t = np.arange(n) / SR
for v in range(30):
    f0 = rng.choice([rng.uniform(110, 140), rng.uniform(190, 240)])
    src = np.sin(2 * np.pi * np.cumsum(f0 * (1 - 0.25 * t / 2.2) / SR)) + rng.normal(0, .2, n)
    gr += (reson(src, 420, 90) + reson(src, 780, 120) * 0.4) * rng.uniform(.5, 1)
gr *= np.minimum(1, t / 0.15) * np.exp(-t * 1.1)
save('groan', room(gr), gain=0.7)
