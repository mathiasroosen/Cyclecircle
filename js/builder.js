// Routebouwer: teken een hoogteprofiel met je vinger, laat er een verzinnen of laad een GPX
import { $, fmt, toast } from './state.js';
import { CLIMBS, CLIMB_ID, myRoutes, saveMyRoute, deleteMyRoute, climbHeights, profileStats, parseGPX, improviseRoute, hAtProfile } from './climbs.js';

const pColor = g => g < -2 ? '#46a8ff' : g < 2 ? '#ffe14a' : g < 4.5 ? '#ffb21a' : g < 7.5 ? '#ff7a1a' : '#ef3b4f';
let ed = null, done = null, drawing = false, lastK = -1, lastH = 0;

// profiel herbemonsteren naar K gelijke punten
function resample(hs, K) { const out = []; for (let k = 0; k <= K; k++) out.push(hAtProfile(1, hs, k / K)); return out; }

export function openBuilder(id, onDone) {
  done = onDone;
  const r = id != null ? myRoutes().find(x => x.id === id) : null;
  ed = r ? { id: r.id, name: r.name, L: r.L, hs: r.hs.slice(), bends: r.bends || 0, cob: !!r.cob } : { ...improviseRoute('col'), name: 'Mijn klim' };
  if (!r) ed.id = undefined;
  $('rbFrom').innerHTML = '<option value="">Begin van een bekende klim…</option>' + CLIMBS.map((c, i) => `<option value="${i}">${c.n} (${fmt(c.L / 1000, 1)} km, ${c.up} hm)</option>`).join('');
  $('rbDel').style.display = r ? '' : 'none';
  sync(); $('rbDlg').showModal(); requestAnimationFrame(draw);
}

function sync() {
  $('rbName').value = ed.name; $('rbLen').value = Math.round(ed.L / 100) / 10; $('rbLenV').textContent = fmt(ed.L / 1000, 1) + ' km';
  const st = profileStats(ed.L, ed.hs), rise = st.top - Math.min(...ed.hs);
  $('rbTop').value = Math.round(rise); $('rbTopV').textContent = Math.round(rise) + ' m'; $('rbH0').value = Math.round(ed.hs[0]);
  $('rbBends').checked = ed.bends > 0; $('rbCob').checked = ed.cob;
  stats();
}
function stats() {
  const st = profileStats(ed.L, ed.hs);
  $('rbStats').innerHTML = `<b>${fmt(ed.L / 1000, 1)} km</b> · <b>${Math.round(st.up)} hm</b> · top op ${Math.round(st.top)} m · gemiddeld ${fmt(st.avg, 1)}% · steilste 100 m <b style="color:${pColor(st.max)}">${fmt(st.max, 1)}%</b>` + (st.max > 25 ? ' <span class="steep">steiler dan 25% is amper te fietsen, tik op Glad maken</span>' : '');
}

function geom() {
  const c = $('rbCv'), w = c.clientWidth, h = c.clientHeight, dpr = Math.min(devicePixelRatio, 2);
  if (c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
  const lo = Math.min(...ed.hs), hi = Math.max(lo + 20, Math.max(...ed.hs)), pad = (hi - lo) * .12;
  return { c, w, h, dpr, lo: lo - pad * .3, hi: hi + pad, top: 14, bot: h - 24 };
}
function draw() {
  if (!ed) return; const G = geom(), { c, w, h, dpr, lo, hi, top, bot } = G, x = c.getContext('2d');
  x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, h);
  const Y = v => bot - (v - lo) / (hi - lo) * (bot - top), n = ed.hs.length - 1;
  // raster
  x.strokeStyle = 'rgba(255,255,255,.08)'; x.lineWidth = 1; x.fillStyle = 'rgba(255,255,255,.45)'; x.font = '11px Inter,sans-serif';
  const stepH = [10, 20, 50, 100, 200, 500].find(s => (hi - lo) / s < 6) || 1000;
  for (let v = Math.ceil(lo / stepH) * stepH; v < hi; v += stepH) { x.beginPath(); x.moveTo(0, Y(v)); x.lineTo(w, Y(v)); x.stroke(); x.fillText(v + ' m', 4, Y(v) - 3); }
  const km = ed.L > 4000 ? 1000 : ed.L > 1500 ? 500 : 100; x.textAlign = 'center';
  for (let d = km; d < ed.L; d += km) { const px = d / ed.L * w; x.beginPath(); x.moveTo(px, top); x.lineTo(px, bot); x.stroke(); x.fillText(km >= 1000 ? d / 1000 + ' km' : fmt(d / 1000, 1), px, h - 8); }
  x.textAlign = 'left';
  // gekleurde kolommen per helling
  const cols = Math.min(n, Math.round(w / 4));
  for (let i = 0; i < cols; i++) {
    const a = i / cols, b = (i + 1) / cols, ha = hAtProfile(1, ed.hs, a), hb = hAtProfile(1, ed.hs, b), g = (hb - ha) / ((b - a) * ed.L) * 100;
    x.fillStyle = pColor(g); x.globalAlpha = .85; x.beginPath(); x.moveTo(a * w, bot); x.lineTo(a * w, Y(ha)); x.lineTo(b * w + .6, Y(hb)); x.lineTo(b * w + .6, bot); x.fill();
  }
  x.globalAlpha = 1; x.strokeStyle = '#fff'; x.lineWidth = 2; x.beginPath(); ed.hs.forEach((v, i) => { const px = i / n * w; i ? x.lineTo(px, Y(v)) : x.moveTo(px, Y(v)); }); x.stroke();
  G.Y = Y; return G;
}

// tekenen: vinger of muis zet de hoogte, met een zachte borstel
function paint(e) {
  const G = geom(), r = G.c.getBoundingClientRect(), n = ed.hs.length - 1;
  const fx = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), k = Math.round(fx * n);
  const v = G.lo + (G.bot - (e.clientY - r.top)) / (G.bot - G.top) * (G.hi - G.lo);
  const fill = (kk, vv) => { const br = Math.max(1, Math.round(n / 80)); for (let o = -br; o <= br; o++) { const j = kk + o; if (j < 0 || j > n) continue; const wgt = Math.cos(o / (br + 1) * Math.PI / 2) ** 2; ed.hs[j] += (vv - ed.hs[j]) * wgt; } };
  if (lastK >= 0 && Math.abs(k - lastK) > 1) { const s = Math.sign(k - lastK); for (let j = lastK + s; j !== k; j += s) fill(j, lastH + (v - lastH) * (j - lastK) / (k - lastK)); }
  fill(k, v); lastK = k; lastH = v; draw(); stats();
}

function save() {
  ed.name = ($('rbName').value || 'Mijn route').trim().slice(0, 40);
  const r = saveMyRoute({ id: ed.id, name: ed.name, L: Math.round(ed.L), hs: ed.hs.map(v => Math.round(v * 10) / 10), bends: ed.bends, cob: ed.cob });
  ed.id = r.id; $('rbDel').style.display = ''; return r.id;
}

export function initBuilder() {
  const c = $('rbCv');
  c.addEventListener('pointerdown', e => { drawing = true; lastK = -1; c.setPointerCapture(e.pointerId); if (ed.hs.length < 120) ed.hs = resample(ed.hs, 160); paint(e); });
  c.addEventListener('pointermove', e => { if (drawing) paint(e); });
  const up = () => { if (!drawing) return; drawing = false; lastK = -1; sync(); };
  c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
  $('rbLen').oninput = e => { ed.L = Math.max(500, +e.target.value * 1000); $('rbLenV').textContent = fmt(ed.L / 1000, 1) + ' km'; draw(); stats(); };
  $('rbTop').oninput = e => { const lo = Math.min(...ed.hs), cur = Math.max(1, Math.max(...ed.hs) - lo), f = Math.max(5, +e.target.value) / cur; ed.hs = ed.hs.map(v => lo + (v - lo) * f); $('rbTopV').textContent = Math.round(+e.target.value) + ' m'; draw(); stats(); };
  $('rbH0').onchange = e => { const d = (+e.target.value || 0) - ed.hs[0]; ed.hs = ed.hs.map(v => v + d); draw(); stats(); };
  $('rbBends').onchange = e => { ed.bends = e.target.checked ? Math.max(4, Math.round(ed.L / 1200)) : 0; };
  $('rbCob').onchange = e => { ed.cob = e.target.checked; };
  $('rbName').oninput = e => { ed.name = e.target.value; };
  document.querySelectorAll('#rbDlg [data-gen]').forEach(b => b.onclick = () => { const id = ed.id; ed = { ...improviseRoute(b.dataset.gen), cob: false }; ed.id = id; sync(); draw(); });
  $('rbFrom').onchange = e => { if (e.target.value === '') return; const cl = CLIMBS[+e.target.value], d = climbHeights(cl, Math.max(25, cl.L / 300)); const id = ed.id; ed = { name: cl.k + ' (mijn versie)', L: d.L, hs: d.hs, bends: d.bends, cob: d.cob, id }; e.target.value = ''; sync(); draw(); };
  // glad strijken en hellingen beperken tot 20%
  $('rbSmooth').onclick = () => {
    const n = ed.hs.length - 1, dx = ed.L / n, cap = .2 * dx; let h = ed.hs.slice();
    for (let p = 0; p < 3; p++) h = h.map((v, i) => i === 0 || i === n ? v : (h[i - 1] + 2 * v + h[i + 1]) / 4);
    for (let it = 0; it < 4; it++) { for (let i = 1; i <= n; i++) h[i] = Math.max(h[i - 1] - cap, Math.min(h[i - 1] + cap, h[i])); }
    ed.hs = h; sync(); draw();
  };
  $('rbGpx').onclick = () => $('rbFile').click();
  $('rbFile').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try { const g = parseGPX(await f.text()); const id = ed.id; ed = { name: g.name || f.name.replace(/\.gpx$/i, ''), L: g.L, hs: g.hs, bends: Math.round(g.L / 1500), cob: false, id }; sync(); draw(); toast('GPX geladen: ' + fmt(g.L / 1000, 1) + ' km. Het hoogteprofiel wordt gebruikt, de weg zelf tekent Cyclecircle.', 6000); }
    catch (err) { toast('Deze GPX lukt niet: ' + err.message, 6000); }
  };
  $('rbSave').onclick = () => { save(); toast('Route bewaard bij Mijn routes.', 3000); };
  $('rbRide').onclick = () => { const id = save(); $('rbDlg').close(); done && done(id); };
  $('rbDel').onclick = () => { if (ed.id == null || !confirm('Route "' + ed.name + '" verwijderen?')) return; deleteMyRoute(ed.id); $('rbDlg').close(); done && done(null); };
  $('rbClose').onclick = () => { $('rbDlg').close(); done && done(null); };
  addEventListener('resize', () => { if ($('rbDlg').open) draw(); });
}
