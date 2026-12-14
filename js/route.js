// Parcours: verzonnen lussen en echte stad
const aMin = a => { let m = Infinity; for (const v of a) if (v < m) m = v; return m; }, aMax = a => { let m = -Infinity; for (const v of a) if (v > m) m = v; return m; }; // geen spread: lange lijsten laten de stack overlopen
export const ROUTES = [
  { name: 'Heuvelland', R: 1150, amp: [[22, 2300], [7, 700], [2.5, 260]], maxG: .075, lobes: [.22, 3, .09, 5] },
  { name: 'Polderlus', R: 900, amp: [[1.5, 900], [.6, 300]], maxG: .012, lobes: [.12, 2, .06, 4] },
  { name: 'Klimlus', R: 1500, amp: [[60, 4000], [12, 900], [3, 300]], maxG: .1, lobes: [.18, 3, .07, 7] },
];

export function noise2(x, z, amp) {
  let h = 0;
  amp.forEach(([a, w], i) => { const k = 6.283 / w; h += a * (Math.sin(x * k + i * 1.3) * Math.cos(z * k * .83 + i * .7) + .5 * Math.sin((x * .6 + z * .8) * k + i)); });
  return h;
}

export function finishRoute(r) { return finish(r); }
function finish(r) {
  const N = r.pts.length; r.N = N;
  r.s = [0];
  for (let i = 1; i <= N; i++) { const a = r.pts[i - 1], b = r.pts[i % N]; r.s.push(r.s[i - 1] + Math.max(.01, Math.hypot(b[0] - a[0], b[1] - a[1]))); }
  r.len = r.s[N]; r.base = aMin(r.h);
  // totale klim
  let up = 0; for (let i = 0; i < N; i++) { const d = r.h[(i + 1) % N] - r.h[i]; if (d > 0) up += d; } r.climb = up;
  // grid voor dichtstbijzijnde punt
  const cell = 30, grid = new Map();
  r.pts.forEach((p, i) => { const k = Math.floor(p[0] / cell) + ',' + Math.floor(p[1] / cell); (grid.get(k) || grid.set(k, []).get(k)).push(i); });
  r.nearest = (x, z, rad) => {
    const cx = Math.floor(x / cell), cz = Math.floor(z / cell), n = Math.ceil(rad / cell); let best = 1e9, bi = -1;
    for (let a = -n; a <= n; a++) for (let b = -n; b <= n; b++) {
      const l = grid.get((cx + a) + ',' + (cz + b));
      if (l) for (const i of l) { const p = r.pts[i]; const q = Math.hypot(p[0] - x, p[1] - z); if (q < best) { best = q; bi = i; } }
    }
    return [best, bi];
  };
  return r;
}

export function procRoute(idx) {
  const R = ROUTES[idx], N = 2400, pts = [];
  for (let i = 0; i < N; i++) {
    const th = i / N * 6.283;
    const r = R.R * (1 + R.lobes[0] * Math.sin(R.lobes[1] * th) + R.lobes[2] * Math.cos(R.lobes[3] * th + 1));
    pts.push([Math.cos(th) * r, Math.sin(th) * r]);
  }
  const raw = pts.map(p => noise2(p[0], p[1], R.amp));
  let mg = 0;
  for (let i = 0; i < N; i++) { const a = pts[i], b = pts[(i + 1) % N]; const g = Math.abs(raw[(i + 1) % N] - raw[i]) / Math.hypot(b[0] - a[0], b[1] - a[1]); if (g > mg) mg = g; }
  const k = Math.min(1, R.maxG / mg);
  let h = raw.map(v => v * k);
  for (let p = 0; p < 3; p++) h = h.map((v, i) => (h[(i - 1 + N) % N] + 2 * v + h[(i + 1) % N]) / 4);
  return finish({ kind: 'proc', name: R.name, pts, h, k, amp: R.amp, start: 0 });
}

export function cityRoute(d) {
  const pts = d.pts.map(p => [p[0], p[1]]), h = d.pts.map(p => p[2]), N = pts.length;
  const names = new Array(N);
  d.streets.forEach(([i, n], k) => { const e = k + 1 < d.streets.length ? d.streets[k + 1][0] : N; for (let j = i; j < e; j++) names[j] = n; });
  const r = finish({ kind: 'city', name: d.name, pts, h, names, city: d });
  r.start = r.s[d.wp[0].i];
  r.cob = new Uint8Array(N); for (const [a, b] of (d.cob || [])) for (let i = a; i <= b && i < N; i++) r.cob[i] = 1;
  return r;
}

export function idxAt(r, d) {
  d = ((d % r.len) + r.len) % r.len;
  let lo = 0, hi = r.N;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (r.s[m] <= d) lo = m; else hi = m; }
  return lo;
}
export function at(r, d) {
  d = ((d % r.len) + r.len) % r.len;
  const i = idxAt(r, d), j = (i + 1) % r.N, t = (d - r.s[i]) / (r.s[i + 1] - r.s[i]);
  const a = r.pts[i], b = r.pts[j];
  return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, y: r.h[i] + (r.h[j] - r.h[i]) * t, i };
}
export function gradeAt(r, d) { const a = at(r, d - 15), b = at(r, d + 15); return (b.y - a.y) / 30; }

// Open pad (vrij rijden): geen lus, lengte = laatste punt
export function makePath(pts, h, names, city) {
  const N = pts.length, s = [0];
  for (let i = 1; i < N; i++) s.push(s[i - 1] + Math.max(.01, Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])));
  s.push(s[N - 1] + .01);
  return { kind: 'free', free: true, name: city.name, pts, h, names, city, N, s, len: s[N - 1] + .01, base: aMin(h), climb: 0, start: 0 };
}

// Net van alle wegpunten (voor wereldopbouw en stadion)
export function netRoute(d, coords) {
  const pts = [], h = [];
  d.edges.forEach((e, i) => e.p.forEach((q, k) => { const c = coords ? coords[i][k] : q; pts.push([c[0], c[1]]); h.push(q[2]); }));
  const r = finish({ kind: 'net', name: d.name, pts, h, city: d, start: 0 });
  return r;
}
