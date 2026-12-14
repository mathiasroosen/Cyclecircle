// Bekende klimmen, eigen routes (getekend, verzonnen of uit een GPX) en de lus die er een wereld van maakt
import { finishRoute } from './route.js';
const mn = a => { let m = Infinity; for (const v of a) if (v < m) m = v; return m; }, mx_ = a => { let m = -Infinity; for (const v of a) if (v > m) m = v; return m; };
import { store } from './state.js';

// Hellingen per stuk (standaard per km, 'st' = stuklengte in m). De totalen kloppen met de gepubliceerde cijfers,
// het verloop per stuk is een benadering. h0 = hoogte aan de voet.
export const CLIMBS = [
  { n: "Alpe d'Huez", k: 'Alpe', from: 'Bourg-d\'Oisans', L: 13800, up: 1071, h0: 740, g: [10.4, 8.9, 8.6, 7.6, 8.9, 8.5, 7.9, 7.5, 8.9, 8.3, 7, 8, 5.9, 2.5], bends: 21 },
  { n: 'Col du Tourmalet', k: 'Tourmalet', from: 'Luz-Saint-Sauveur', L: 18800, up: 1404, h0: 711, g: [4.5, 5.5, 6.5, 7.2, 7.6, 7.3, 7, 6.8, 7.6, 8, 8.5, 8.3, 8.7, 9.2, 9.5, 8.7, 10, 9.5, 8.5], bends: 8 },
  { n: 'Passo dello Stelvio', k: 'Stelvio', from: 'Prato allo Stelvio', L: 24300, up: 1808, h0: 950, g: [4.5, 5, 5.5, 6, 6.5, 7, 7.5, 7.8, 7.5, 8, 8.5, 8.5, 8.8, 8.2, 8, 7.5, 8, 8.5, 8.3, 8, 8, 8.5, 8.5, 8, 7.5], bends: 48 },
  { n: 'Col du Galibier', k: 'Galibier', from: 'Valloire', L: 18100, up: 1245, h0: 1401, g: [3, 4, 6, 6.5, 7, 4, 5, 5, 6, 6, 7, 7, 7, 8, 8, 9.2, 9.5, 10, 11], bends: 6 },
  { n: 'Col du Pré', k: 'Col du Pré', from: 'Beaufort', L: 12600, up: 975, h0: 740, g: [7, 8, 9, 8.5, 9, 8.5, 8.6, 7, 7.5, 7, 6.5, 6.5, 5], bends: 14 },
  { n: 'Mortirolo', k: 'Mortirolo', from: 'Mazzo di Valtellina', L: 12400, up: 1300, h0: 552, g: [8, 10, 11, 12, 12.5, 11, 11, 10, 10, 10.5, 10, 8, 6], bends: 33 },
  { n: 'Monte Zoncolan', k: 'Zoncolan', from: 'Ovaro', L: 10100, up: 1203, h0: 527, g: [8, 10, 12, 14, 15, 15, 13, 13, 11.5, 10, 8], bends: 10 },
  { n: 'Alto de l\'Angliru', k: 'Angliru', from: 'La Vega', L: 12500, up: 1266, h0: 307, g: [6.5, 7.5, 6.5, 9, 4, 9.2, 13.5, 12, 14, 12.5, 16, 10.5, 8.5], bends: 12 },
  { n: 'Muur van Geraardsbergen', k: 'Muur', from: 'Geraardsbergen', L: 1075, up: 92, h0: 18, st: 100, g: [3, 5, 7, 9, 12, 14, 19, 9, 4, 11, 8], cob: true },
  { n: 'Koppenberg', k: 'Koppenberg', from: 'Melden', L: 600, up: 64, h0: 18, st: 100, g: [8, 14, 20, 22, 9, 4], cob: true },
  { n: 'Mur de Huy', k: 'Huy', from: 'Hoei', L: 1300, up: 125, h0: 75, st: 100, g: [5, 7, 9, 11, 14, 19, 25, 17, 12, 10, 8, 6, 4] },
  { n: 'La Redoute', k: 'Redoute', from: 'Remouchamps', L: 1600, up: 142, h0: 150, st: 100, g: [6, 8, 10, 13, 14, 12, 10, 9, 9, 8, 8, 7, 7, 6, 6, 5] },
  { n: 'Cauberg', k: 'Cauberg', from: 'Valkenburg', L: 1200, up: 70, h0: 85, st: 100, g: [4, 6, 8, 11, 9, 6, 5, 4, 3.5, 3, 2.5, 3] },
];
export const CLIMB_ID = 100, MY_ID = 200;

// hoogtes om de 'step' m langs de klim
export function climbHeights(c, step = 25) {
  const st = c.st || 1000, raw = [];
  for (let d = 0; d <= c.L; d += step) raw.push(d);
  let h = c.h0; const out = [c.h0];
  for (let i = 1; i < raw.length; i++) { const k = Math.min(c.g.length - 1, Math.floor((raw[i] - step / 2) / st)); h += c.g[k] / 100 * step; out.push(h); }
  // schalen naar de echte hoogtemeters
  const f = c.up / (out[out.length - 1] - c.h0); return { L: c.L, hs: out.map(v => c.h0 + (v - c.h0) * f), cob: !!c.cob, bends: c.bends || 0 };
}

/* ---------- mijn routes ---------- */
export const myRoutes = () => store.get('myroutes', []);
export function saveMyRoute(r) {
  const list = myRoutes(); if (!r.id) { r.id = store.get('myroutesNext', MY_ID); store.set('myroutesNext', r.id + 1); }
  const i = list.findIndex(x => x.id === r.id); if (i >= 0) list[i] = r; else list.push(r);
  store.set('myroutes', list); return r;
}
export function deleteMyRoute(id) { store.set('myroutes', myRoutes().filter(r => r.id !== id)); }
export function routeDef(id) {
  if (id >= MY_ID) { const r = myRoutes().find(x => x.id === id); return r ? { n: r.name, L: r.L, hs: r.hs, cob: !!r.cob, bends: r.bends || 0 } : null; }
  const c = CLIMBS[id - CLIMB_ID]; if (!c) return null;
  return { n: c.n, ...climbHeights(c), climb: c };
}

// hoogte op afstand d bij gelijk verdeelde punten
export function hAtProfile(L, hs, d) {
  const t = Math.max(0, Math.min(1, d / L)) * (hs.length - 1), i = Math.min(hs.length - 2, Math.floor(t)), f = t - i;
  return hs[i] + (hs[i + 1] - hs[i]) * f;
}
export function profileStats(L, hs) {
  let up = 0, mx = 0; for (let i = 1; i < hs.length; i++) up += Math.max(0, hs[i] - hs[i - 1]);
  const w = Math.min(100, L / 4); for (let d = 0; d + w <= L; d += w / 4) mx = Math.max(mx, (hAtProfile(L, hs, d + w) - hAtProfile(L, hs, d)) / w);
  const top = mx_(hs), avg = (top - hs[0]) / Math.max(1, L * (hs.indexOf(top) / (hs.length - 1)));
  return { up, max: mx * 100, avg: avg * 100, top };
}

/* ---------- GPX ---------- */
export function parseGPX(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const pts = [...doc.querySelectorAll('trkpt, rtept')].map(p => [+p.getAttribute('lat'), +p.getAttribute('lon'), +(p.querySelector('ele') || {}).textContent]).filter(p => isFinite(p[0]) && isFinite(p[2]) && p[2] !== 0);
  if (pts.length < 2) throw new Error('geen punten met hoogte gevonden');
  const R = 6371000, rad = Math.PI / 180, ds = [0];
  for (let i = 1; i < pts.length; i++) { const [a, b] = [pts[i - 1], pts[i]], dl = (b[0] - a[0]) * rad, dn = (b[1] - a[1]) * rad, x = Math.sin(dl / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dn / 2) ** 2; ds.push(ds[i - 1] + 2 * R * Math.asin(Math.sqrt(x))); }
  const L = ds[ds.length - 1]; if (L < 200) throw new Error('route is korter dan 200 m');
  const K = Math.max(40, Math.min(600, Math.round(L / 50))), hs = []; let j = 0;
  for (let k = 0; k <= K; k++) { const d = k / K * L; while (j < ds.length - 2 && ds[j + 1] < d) j++; const f = (d - ds[j]) / Math.max(.01, ds[j + 1] - ds[j]); hs.push(pts[j][2] + (pts[j + 1][2] - pts[j][2]) * Math.max(0, Math.min(1, f))); }
  // gps-ruis glad strijken
  let s = hs; for (let p = 0; p < 2; p++) s = s.map((v, i) => i === 0 || i === s.length - 1 ? v : (s[i - 1] + 2 * v + s[i + 1]) / 4);
  const name = ((doc.querySelector('trk > name, rte > name, metadata > name') || {}).textContent || '').trim();
  return { name, L, hs: s };
}

/* ---------- verzonnen routes ---------- */
const rnd = (a, b) => a + Math.random() * (b - a);
// hellingen per stuk -> hoogtes
function fromGrades(segs, h0) { const out = [h0]; let h = h0; for (const [len, g] of segs) { const n = Math.max(1, Math.round(len / 50)); for (let i = 0; i < n; i++) { h += g / 100 * len / n; out.push(h); } } return out; }
export function improvise(kind) {
  const segs = [];
  if (kind === 'glooiend') { for (let i = 0; i < 14; i++) segs.push([rnd(400, 1200), rnd(-4, 5)]); return { name: 'Glooiend rondje', L: 0, segs, h0: 40 }; }
  if (kind === 'muur') { segs.push([300, 0.5], [150, rnd(4, 7)]); for (let i = 0; i < 6; i++) segs.push([100, rnd(10, 22)]); segs.push([150, rnd(3, 6)], [200, 0]); return { name: 'Steile muur', segs, h0: 30 }; }
  if (kind === 'bergrit') { for (let c = 0; c < 3; c++) { segs.push([rnd(800, 2000), rnd(0, 2)]); const n = Math.round(rnd(4, 9)), avg = rnd(5, 9); for (let i = 0; i < n; i++) segs.push([1000, Math.max(2, avg + rnd(-2.5, 2.5))]); if (c < 2) for (let i = 0; i < n - 1; i++) segs.push([1000, -rnd(5, 8)]); } return { name: 'Bergrit met drie cols', segs, h0: 400 }; }
  // lange col
  segs.push([600, rnd(1, 3)]); const n = Math.round(rnd(9, 16)), avg = rnd(6, 8.5);
  for (let i = 0; i < n; i++) segs.push([1000, Math.max(3, avg + rnd(-2.5, 2.5) + (i > n - 4 ? 1.5 : 0))]);
  return { name: 'Verzonnen col', segs, h0: 600 };
}
export function improviseRoute(kind) {
  const r = improvise(kind), hs = fromGrades(r.segs, r.h0), L = r.segs.reduce((a, s) => a + s[0], 0);
  // naar ongeveer 120 gelijk verdeelde punten
  const K = Math.min(400, Math.max(40, Math.round(L / 60))), N = hs.length - 1, out = [];
  for (let k = 0; k <= K; k++) { const t = k / K * N, i = Math.min(N - 1, Math.floor(t)); out.push(hs[i] + (hs[i + 1] - hs[i]) * (t - i)); }
  return { name: r.name, L, hs: out, bends: kind === 'col' || kind === 'bergrit' ? Math.round(L / 1500) : 0 };
}

/* ---------- van profiel naar rijdbare lus ----------
   De lus is spiegelsymmetrisch: heen de klim, terug langs de andere kant dezelfde weg naar beneden.
   Zo liggen tegenoverliggende punten even hoog en kan het landschap tussen beide wegen mooi aansluiten. */
export function climbRoute(def) {
  const F = 320, T = 220, half = F + def.L + T, len = half * 2;
  // vorm: golvende ellips, met haarspeldbochten als de klim die heeft
  let seed = 0; for (const ch of def.n) seed = (seed * 31 + ch.charCodeAt(0)) % 9973;
  const ph = seed / 9973 * 6.283, a1 = .08 + (seed % 7) * .01, a2 = .05, ecc = 1.35;
  const M = 6000, shape = th => 1 + a1 * Math.cos(3 * th) + a2 * Math.cos(5 * th) + .025 * Math.cos(11 * th);
  const ring = wig => { const pts = []; for (let i = 0; i < M; i++) { const th = i / M * 6.283, r = shape(th) + wig(th); pts.push([Math.cos(th) * r * ecc, Math.sin(th) * r]); } return pts; };
  const perim = pts => { let p = 0; for (let i = 0; i < M; i++) { const a = pts[i], b = pts[(i + 1) % M]; p += Math.hypot(b[0] - a[0], b[1] - a[1]); } return p; };
  let raw = ring(() => 0), sc = len / perim(raw);
  // bochtenwerk op de klim (en gespiegeld op de afdaling): slingers naar binnen en buiten
  if (def.bends) {
    const nb = def.bends, wl = def.L / nb, amp = Math.min(170, Math.max(35, wl * .3)) / sc;
    const wig = th => { const u = Math.abs(th > Math.PI ? th - 6.283 : th) / Math.PI, q = u * half - F; if (q < 150 || q > def.L - 80) return 0; return Math.sin(q / wl * Math.PI) * amp * Math.min(1, (q - 150) / 300, (def.L - 80 - q) / 300); };
    raw = ring(wig); sc = len / perim(raw);
  }
  const N = Math.max(1200, Math.min(16000, Math.round(len / 3.5)));
  // gelijk verdeelde punten op de omtrek
  const cum = [0]; for (let i = 1; i <= M; i++) { const a = raw[i - 1], b = raw[i % M]; cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]) * sc); }
  const pts = []; let j = 0;
  for (let k = 0; k < N; k++) { const s = k / N * len; while (cum[j + 1] < s) j++; const f = (s - cum[j]) / (cum[j + 1] - cum[j]), a = raw[j], b = raw[(j + 1) % M]; pts.push([(a[0] + (b[0] - a[0]) * f) * sc, (a[1] + (b[1] - a[1]) * f) * sc]); }
  // hoogtes
  const hS = s => { const q = s - F; return hAtProfile(def.L, def.hs, q); };
  let h = pts.map((p, k) => { const s = k / N * len; return hS(s <= half ? s : len - s); });
  const win = Math.max(1, Math.round(12 / (len / N)));
  for (let p = 0; p < 3; p++) { const c = h.slice(); for (let k = 0; k < N; k++) { let a = 0; for (let o = -win; o <= win; o++) a += c[(k + o + N) % N]; h[k] = a / (2 * win + 1); } }
  // landschap: hoogte volgt de x-as (beide helften even hoog), bergflanken buiten de lus
  const xs = pts.map(p => p[0]), x0 = mn(xs), x1 = mx_(xs), B = 40, nb = Math.ceil((x1 - x0) / B) + 1, sum = new Float64Array(nb), cnt = new Float64Array(nb);
  pts.forEach((p, k) => { const b = Math.round((p[0] - x0) / B); sum[b] += h[k]; cnt[b]++; });
  const hx = []; let last = h[0]; for (let b = 0; b < nb; b++) { if (cnt[b]) last = sum[b] / cnt[b]; hx.push(last); }
  for (let p = 0; p < 4; p++) for (let b = 1; b < nb - 1; b++) hx[b] = (hx[b - 1] + 2 * hx[b] + hx[b + 1]) / 4;
  const rx = (x1 - x0) / 2, rz = mx_(pts.map(p => Math.abs(p[1]))), lo = mn(h), hi = mx_(h), rel = hi - lo;
  const amp = [[Math.max(6, rel * .05), 900], [Math.max(2, rel * .015), 260]];
  const terrain = (x, z) => {
    const b = Math.max(0, Math.min(nb - 1, (x - x0) / B)), i = Math.min(nb - 2, Math.floor(b)), base = hx[i] + (hx[i + 1] - hx[i]) * (b - i);
    const e = Math.hypot(x / (rx * 1.05), z / (rz * 1.05)), wob = Math.sin(x * .004 + seed) * Math.cos(z * .0035) * .5 + .5;
    const flank = e > 1.12 ? Math.min(1, (e - 1.12) * 1.6) * (80 + rel * .35) * (.6 + wob * .8) : 0;
    const valley = e < .75 ? -(.75 - e) * Math.min(120, rel * .12) : 0;
    let n = 0; for (const [a, w] of amp) { const kk = 6.283 / w; n += a * Math.sin(x * kk + seed) * Math.cos(z * kk * .83); }
    return base + flank + valley + n;
  };
  const r = finishRoute({ kind: 'climb', name: def.n, pts, h, k: 1, amp: [[0, 1]], start: F - 90 });
  r.terrain = terrain; r.alpine = hi > 1300; r.kom = { a: 90, b: 90 + def.L, top: hS(F + def.L) };
  r.topAt = half - T / 2; r.cobAB = def.cob ? [Math.round(F / len * N), Math.round((F + def.L) / len * N)] : null;
  if (r.cobAB) { r.cob = new Uint8Array(N); for (let i = r.cobAB[0]; i <= r.cobAB[1]; i++) r.cob[i] = 1; }
  r.treeN = Math.min(7000, Math.round(len / 6));
  return r;
}
