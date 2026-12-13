// Ritsamenvatting: grafiek, beste prestaties, vermogenszones, ervaringspunten en badges
import { $, fmt, toast, store, cfg } from './state.js';
import { allRides, getRide, toFIT, downloadFit } from './rides.js';
import { zoneColor } from './workout.js';
const aMin = a => { let m = Infinity; for (const v of a) if (v < m) m = v; return m; }, aMax = a => { let m = -Infinity; for (const v of a) if (v > m) m = v; return m; }; // geen spread: lange lijsten laten de stack overlopen

const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hms = s => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };

/* ---------- niveaus ---------- */
// XP: 20 per km, 1 per 2 hoogtemeters, 1 per minuut, plus badges
export const xpFor = r => Math.round(r.dist / 1000 * 20 + (r.up || 0) / 2 + r.dur / 60);
const LV = [0]; for (let i = 1; i < 60; i++) LV.push(LV[i - 1] + 500 + (i - 1) * 250);
export function levelOf(xp) { let l = 0; while (l + 1 < LV.length && xp >= LV[l + 1]) l++; return { lvl: l + 1, from: LV[l], to: LV[l + 1] ?? LV[l] + 1e4, pct: (xp - LV[l]) / ((LV[l + 1] ?? LV[l] + 1e4) - LV[l]) }; }
export function showLevel() {
  const xp = store.get('xp', 0), L = levelOf(xp), el = $('sLvl'); if (!el) return;
  el.innerHTML = `<b>Niveau ${L.lvl}</b><i style="width:${(L.pct * 100).toFixed(0)}%"></i>`;
}

/* ---------- badges ---------- */
export const BADGES = [
  ['eerste', 'Eerste rit', 'Je eerste rit bewaard', (r) => true],
  ['uur', 'Uurtje', 'Een uur in één rit', r => r.dur >= 3600],
  ['km30', 'Dertiger', '30 km in één rit', r => r.dist >= 30000],
  ['km50', 'Halve honderd', '50 km in één rit', r => r.dist >= 50000],
  ['hm300', 'Klimgeit', '300 hoogtemeters in één rit', r => (r.up || 0) >= 300],
  ['tot100', '100 km totaal', 'Samen 100 km gefietst', (r, t) => t.km >= 100],
  ['tot500', '500 km totaal', 'Samen 500 km gefietst', (r, t) => t.km >= 500],
  ['tot1000', '1000 km totaal', 'Samen 1000 km gefietst', (r, t) => t.km >= 1000],
  ['week3', 'Drie op een week', 'Drie ritten in zeven dagen', (r, t) => t.week >= 3],
  ['stayen', 'Matchdag', 'Langs Stayen gefietst tijdens een match', (r, t, f) => f.stayen],
  ['goal', 'Goal gezien', 'Een goal van STVV beleefd aan Stayen', (r, t, f) => f.goal],
  ['nacht', 'Nachtuil', 'Gefietst bij nacht', (r, t, f) => f.night],
  ['regen', 'Regenrijder', 'Gefietst in de regen', (r, t, f) => f.rain],
  ['pr', 'Recordjager', 'Een record op een segment gezet', (r, t, f) => f.pr],
  ['spook', 'Spookjager', 'Sneller dan je eigen spookrenner', (r, t, f) => f.ghost],
  ['training', 'Huiswerk gemaakt', 'Een volledige training afgewerkt', (r, t, f) => f.wo],
  ['ftp', 'Getest', 'Een FTP-test gedaan', (r, t, f) => f.ftp],
  ['race', 'Winnaar', 'Een wedstrijd tegen de meerijders gewonnen', (r, t, f) => f.raceWin],
  ['tongeren', 'Ambiorix gegroet', 'De volledige Tongeren-rit', r => /Tongeren/.test(r.world) && r.dist >= 45000],
  ['haspengouw', 'Haspengouwer', 'De volledige Haspengouw-rit', r => /Haspengouw/.test(r.world) && r.dist >= 40000],
];
export function badgeList() { const got = store.get('badges', {}); return BADGES.map(([id, n, d]) => ({ id, n, d, at: got[id] })); }

/* ---------- analyse ---------- */
function analyse(r) {
  const s = r.s, p = s.map(x => x[1]), n = p.length;
  // genormaliseerd vermogen
  let np = 0; if (n >= 30) { let sum = 0, acc = 0; const q = []; for (let i = 0; i < n; i++) { q.push(p[i]); sum += p[i]; if (q.length > 30) sum -= q.shift(); if (i >= 29) { acc += Math.pow(sum / 30, 4); } } np = Math.pow(acc / (n - 29), .25); }
  const best = w => { if (n < w) return null; let s2 = 0, b = 0; for (let i = 0; i < n; i++) { s2 += p[i]; if (i >= w) s2 -= p[i - w]; if (i >= w - 1) b = Math.max(b, s2 / w); } return b; };
  const curve = [[5, '5 s'], [60, '1 min'], [300, '5 min'], [1200, '20 min']].map(([w, l]) => ({ w, l, p: best(w) }));
  const ftp = cfg.ftp, zones = [0, 0, 0, 0, 0, 0], lim = [.55, .75, .9, 1.05, 1.2];
  for (const x of p) { const f = x / ftp; let z = 0; while (z < 5 && f >= lim[z]) z++; zones[z]++; }
  const IF = np / ftp, tss = n * np * IF / (ftp * 3600) * 100;
  return { np, curve, zones, IF, tss };
}

/* ---------- na een rit: XP, badges, records ---------- */
export async function afterRide(r, flags = {}) {
  const list = await allRides().catch(() => [r]);
  const km = list.reduce((a, x) => a + x.dist / 1000, 0), week = list.filter(x => x.start > Date.now() - 7 * 864e5).length;
  const got = store.get('badges', {}), fresh = [];
  for (const [id, n, d, test] of BADGES) if (!got[id] && test(r, { km, week }, flags)) { got[id] = Date.now(); fresh.push({ id, n, d }); }
  store.set('badges', got);
  const xpOld = store.get('xp', 0), gain = xpFor(r) + fresh.length * 100, xp = xpOld + gain; store.set('xp', xp);
  const A = analyse(r), pbs = store.get('pbs', {}), newPb = [];
  for (const c of A.curve) if (c.p && (!pbs[c.w] || c.p > pbs[c.w])) { if (pbs[c.w]) newPb.push(c.w); pbs[c.w] = Math.round(c.p); }
  store.set('pbs', pbs);
  const res = { gain, xpOld, xp, fresh, newPb };
  r.result = res; showLevel();
  return res;
}

/* ---------- venster ---------- */
export async function showSummary(rOrId) {
  const r = typeof rOrId === 'object' ? rOrId : await getRide(rOrId); if (!r || !r.s || !r.s.length) return;
  const A = analyse(r), res = r.result, pbs = store.get('pbs', {});
  const tiles = [
    [fmt(r.dist / 1000, 1), 'km'], [hms(r.dur), 'tijd'], [r.avgP, 'W gemiddeld'], [Math.round(A.np), 'W genormaliseerd'],
    [r.maxP, 'W max'], [r.avgHr || '–', 'bpm gemiddeld'], [r.kj, 'kJ'], [Math.round(r.up || 0), 'hoogtemeters'],
    [fmt(A.IF, 2), 'intensiteit'], [Math.round(A.tss), 'TSS (belasting)'], [r.avgCad || '–', 'rpm gemiddeld'], [r.maxHr || '–', 'bpm max'],
  ];
  const L1 = res ? levelOf(res.xpOld) : null, L2 = levelOf(store.get('xp', 0));
  const zn = ['Herstel', 'Duur', 'Tempo', 'Drempel', 'VO2max', 'Anaeroob'], zc = [.4, .65, .82, .97, 1.12, 1.4], zmax = Math.max(1, ...A.zones);
  $('sumBody').innerHTML = `
    <p class="small">${esc(new Date(r.start).toLocaleString('nl-BE', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }))} · ${esc(r.world)}</p>
    ${res ? `<div class="xp"><b>+${res.gain} XP</b><span>${L2.lvl > L1.lvl ? 'Niveau omhoog! Je bent nu niveau ' + L2.lvl : 'Niveau ' + L2.lvl + ' · nog ' + (L2.to - res.xp) + ' XP tot niveau ' + (L2.lvl + 1)}</span><i style="width:${(L2.pct * 100).toFixed(0)}%"></i></div>` : ''}
    ${res && res.fresh.length ? `<div class="badges new">${res.fresh.map(b => `<div class="badge"><em>★</em><b>${esc(b.n)}</b><span>${esc(b.d)}</span></div>`).join('')}</div>` : ''}
    <div class="stats">${tiles.map(([v, l]) => `<div><b class="num">${v}</b><small>${l}</small></div>`).join('')}</div>
    <canvas id="sumC"></canvas>
    <div class="legend"><span style="--c:#ff6a13">vermogen</span><span style="--c:#ff4d6d">hartslag</span><span style="--c:rgba(255,255,255,.35)">hoogte</span></div>
    <h3>Beste prestaties</h3>
    <div class="curve">${A.curve.map(c => `<div><small>${c.l}</small><b class="num">${c.p ? Math.round(c.p) : '–'}</b><span>${c.p ? 'W' + (res && res.newPb.includes(c.w) ? ' · <em>record!</em>' : pbs[c.w] && pbs[c.w] > Math.round(c.p) ? ' · record ' + pbs[c.w] : '') : ''}</span></div>`).join('')}</div>
    <h3>Tijd per zone <small>(FTP ${cfg.ftp} W)</small></h3>
    <div class="zones">${A.zones.map((z, i) => `<div><span>Z${i + 1} ${zn[i]}</span><i style="width:${(z / zmax * 100).toFixed(1)}%;background:${zoneColor(zc[i])}"></i><em>${hms(z)}</em></div>`).join('')}</div>`;
  $('sumFit').onclick = () => { downloadFit(r); };
  $('sumDlg').showModal();
  requestAnimationFrame(() => drawChart(r));
}
function drawChart(r) {
  const c = $('sumC'), w = c.clientWidth, h = c.clientHeight, dpr = Math.min(devicePixelRatio, 2); c.width = w * dpr; c.height = h * dpr;
  const x = c.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0);
  const s = r.s, n = s.length, X = i => i / (n - 1) * w;
  const sm = (k, win) => { const o = []; let a = 0; const q = []; for (let i = 0; i < n; i++) { q.push(s[i][k]); a += s[i][k]; if (q.length > win) a -= q.shift(); o.push(a / q.length); } return o; };
  const alt = s.map(v => v[6]), lo = aMin(alt), hi = aMax(alt) + 1;
  x.fillStyle = 'rgba(255,255,255,.12)'; x.beginPath(); x.moveTo(0, h); alt.forEach((a, i) => x.lineTo(X(i), h - (a - lo) / (hi - lo) * h * .45)); x.lineTo(w, h); x.fill();
  const p = sm(1, 10), pm = Math.max(cfg.ftp * 1.4, ...p) * 1.05;
  // FTP-lijn
  x.strokeStyle = 'rgba(255,255,255,.25)'; x.setLineDash([4, 4]); x.beginPath(); x.moveTo(0, h - cfg.ftp / pm * h); x.lineTo(w, h - cfg.ftp / pm * h); x.stroke(); x.setLineDash([]);
  x.fillStyle = 'rgba(255,255,255,.5)'; x.font = '11px Inter,sans-serif'; x.fillText('FTP', 4, h - cfg.ftp / pm * h - 4);
  x.strokeStyle = '#ff6a13'; x.lineWidth = 1.6; x.beginPath(); p.forEach((v, i) => i ? x.lineTo(X(i), h - v / pm * h) : x.moveTo(0, h - v / pm * h)); x.stroke();
  if (s.some(v => v[3])) { const hr = sm(3, 5); x.strokeStyle = '#ff4d6d'; x.lineWidth = 1.4; x.beginPath(); let st = false; hr.forEach((v, i) => { if (!v) return; const y = h - (v - 50) / 150 * h; st ? x.lineTo(X(i), y) : (x.moveTo(X(i), y), st = true); }); x.stroke(); }
}

/* ---------- badges in het menu ---------- */
export function renderBadges() {
  const el = $('badgeList'); if (!el) return; const xp = store.get('xp', 0), L = levelOf(xp);
  el.innerHTML = `<div class="xp"><b>Niveau ${L.lvl}</b><span>${xp} XP · nog ${L.to - xp} tot niveau ${L.lvl + 1}</span><i style="width:${(L.pct * 100).toFixed(0)}%"></i></div>
    <div class="badges">${badgeList().map(b => `<div class="badge${b.at ? '' : ' off'}"><em>${b.at ? '★' : '☆'}</em><b>${esc(b.n)}</b><span>${esc(b.d)}</span></div>`).join('')}</div>`;
}
