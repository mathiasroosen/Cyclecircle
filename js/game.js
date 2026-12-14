// Segmenten met persoonlijke records en een spookrenner van je beste ronde
import { $, fmt, toast, store } from './state.js';
import { rec } from './rides.js';
import { say } from './voice.js';
const flag = k => { if (rec.cur) rec.cur.flags[k] = true; };

const tfmt = s => { s = Math.max(0, s); const m = Math.floor(s / 60), r = s - m * 60; return m + ':' + (r < 10 ? '0' : '') + r.toFixed(1); };
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- segmenten ---------- */
export function makeSegments(r) {
  if (r.free) return [];
  const segs = [], L = r.len, start = r.start || 0;
  const lapOf = s => ((s - start) % L + L) % L;
  const sAt = i => r.s[i];
  // sprints die eindigen bij de waypoints (stad) of bij de meet (verzonnen lus)
  const wps = r.city && r.city.wp ? r.city.wp : [{ n: 'de meet', i: 0 }];
  for (const w of wps.slice(0, 6)) {
    const end = lapOf(sAt(w.i)) || L, len = 350;
    if (end - len < 50) continue;
    segs.push({ kind: 'sprint', name: 'Sprint ' + w.n, a: end - len, b: end });
  }
  // de hele klim van een klimroute (bergprijs)
  if (r.kom) { segs.push({ kind: 'klim', name: r.name, a: r.kom.a, b: r.kom.b, gain: r.kom.top }); return segs.filter(s => s.kind === 'klim' || s.b < r.kom.a || s.a > r.kom.b); }
  // steilste klim van ongeveer 1,2 km
  const step = Math.max(1, Math.round(20 / (L / r.N)));
  let best = { g: 0 };
  for (let i = 0; i < r.N; i += step) {
    const a = lapOf(sAt(i)), b = a + 1200; if (b > L - 10) continue;
    const ia = i, ib = r.N ? idxFor(r, (sAt(i) + 1200) % L) : 0; const gain = r.h[ib] - r.h[ia];
    if (gain > best.g) best = { g: gain, a, b, mid: (ia + Math.round((ib - ia + r.N) % r.N / 2)) % r.N };
  }
  if (best.g >= 12) {
    const nm = r.names && r.names[best.mid] ? 'Klim ' + r.names[best.mid] : 'Klim';
    segs.push({ kind: 'klim', name: nm, a: best.a, b: best.b, gain: best.g });
  }
  // overlappende sprints weglaten
  return segs.filter((s, i) => !segs.some((o, j) => j < i && o.kind === s.kind && Math.abs(o.b - s.b) < 200)).sort((x, y) => x.a - y.a);
}
function idxFor(r, d) { let lo = 0, hi = r.N; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (r.s[m] <= d) lo = m; else hi = m; } return lo; }

export const game = { segs: [], active: null, prevLap: null, lapStartT: 0, lapTrace: [], ghost: null, ghostKey: '', laps: 0 };
export function resetGame(r, routeKey) {
  game.segs = makeSegments(r); game.active = null; game.prevLap = null; game.lapStartT = null; game.lapTrace = []; game.laps = 0;
  game.ghostKey = 'ghost:' + routeKey; game.ghost = r.free ? null : store.get(game.ghostKey, null); game.key = routeKey;
}
// lap = afstand in de ronde, t = rittijd in s
export function tickGame(r, lap, t, riding) {
  const el = $('seg');
  if (r.free || !riding) { if (!riding) return; el.classList.remove('show'); return; }
  const prev = game.prevLap; game.prevLap = lap;
  if (game.lapStartT == null) { game.lapStartT = t; game.partial = lap > 60; }
  // nieuwe ronde?
  if (prev != null && prev > r.len - 200 && lap < 200) finishLap(r, t);
  // spoor van deze ronde (elke 25 m)
  const k = Math.floor(lap / 25); if (game.lapTrace.length <= k) game.lapTrace[k] = t - game.lapStartT;
  // segmenten
  if (!game.active) {
    for (const s of game.segs) if (prev != null && prev < s.a && lap >= s.a && lap - s.a < 60) { game.active = { s, t0: t, pr: store.get('pr:' + game.key + ':' + s.name, null) }; say(s.name + '. Go!', 2); break; }
  } else {
    const A = game.active;
    if (lap >= A.s.b || (prev != null && lap < prev - 100)) { // klaar (of rondegrens)
      if (lap >= A.s.b || lap < 200) segDone(A, t);
      game.active = null;
    } else if (lap < A.s.a - 5) game.active = null;
  }
  // weergave
  if (game.active) {
    const A = game.active, left = A.s.b - lap, tt = t - A.t0;
    el.innerHTML = `<b>${esc(A.s.name)}</b><span>nog ${left < 1000 ? Math.round(left) + ' m' : fmt(left / 1000, 1) + ' km'} · ${tfmt(tt)}${A.pr ? ' · record ' + tfmt(A.pr) : ''}</span><i style="width:${Math.min(100, (lap - A.s.a) / (A.s.b - A.s.a) * 100).toFixed(1)}%"></i>`;
    el.className = 'glass show ' + A.s.kind;
  } else {
    const up = game.segs.find(s => s.a > lap && s.a - lap < 300);
    if (up) { el.innerHTML = `<b>${esc(up.name)}</b><span>start over ${Math.round(up.a - lap)} m</span>`; el.className = 'glass show soon ' + up.kind; }
    else el.classList.remove('show');
  }
}
function segDone(A, t) {
  const tt = t - A.t0, key = 'pr:' + game.key + ':' + A.s.name;
  if (!A.pr || tt < A.pr) { store.set(key, tt); if (A.pr) flag('pr'); say((A.pr ? 'Nieuw record! ' : '') + Math.round(tt) + ' seconden.', 2); toast((A.pr ? 'Nieuw record! ' : 'Eerste tijd gezet: ') + A.s.name + ' in ' + tfmt(tt) + (A.pr ? ' (' + (tt - A.pr).toFixed(1).replace('.', ',') + ' s)' : ''), 5000); }
  else toast(A.s.name + ': ' + tfmt(tt) + ' (+' + (tt - A.pr).toFixed(1).replace('.', ',') + ' s op je record)', 4000);
}
function finishLap(r, t) {
  const lt = t - game.lapStartT; game.laps++;
  if (game.lapTrace.length > r.len / 25 * .9) {
    const best = game.ghost;
    if (!best || lt < best.total) { if (best) flag('ghost'); store.set(game.ghostKey, { total: lt, tr: game.lapTrace.map(v => Math.round(v * 10) / 10) }); game.ghost = store.get(game.ghostKey, null); toast('Snelste ronde ooit: ' + tfmt(lt) + '. Je spookrenner rijdt voortaan dit tempo.', 5000); }
    else toast('Ronde ' + game.laps + ': ' + tfmt(lt) + ' (+' + Math.round(lt - best.total) + ' s op je beste)', 4000);
  }
  game.lapStartT = t; game.lapTrace = []; game.partial = false;
}
// Waar was het spook op dit moment van de ronde? Geeft afstand in de ronde of null.
export function ghostLap(t) {
  const g = game.ghost; if (!g || game.lapStartT == null || game.partial) return null;
  const lt = t - game.lapStartT, tr = g.tr;
  if (lt >= g.total) return null;
  let lo = 0, hi = tr.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if ((tr[m] ?? 1e9) <= lt) lo = m; else hi = m; }
  const a = tr[lo] ?? 0, b = tr[hi] ?? a + 1;
  return (lo + Math.min(1, Math.max(0, (lt - a) / Math.max(.01, b - a)))) * 25;
}
// tijdsverschil met het spook op deze plek (positief = achter)
export function ghostGap(lap, t) {
  const g = game.ghost; if (!g || game.lapStartT == null || game.partial) return null;
  const k = Math.floor(lap / 25), gt = g.tr[k]; if (gt == null) return null;
  return (t - game.lapStartT) - gt;
}
