// Trainingen met blokken en doelvermogen (ingebouwd of .zwo uit Zwift/TrainerRoad-sites)
import { $, fmt, toast, store, cfg, live } from './state.js';
import { sendPower, hasControl, setDemoAbs } from './ble.js';
import { rec } from './rides.js';
import { say, durTxt } from './voice.js';
const flag = k => { if (rec.cur) rec.cur.flags[k] = true; };

const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const mmss = s => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

// blok: d = duur (s), p0/p1 = deel van FTP aan begin/einde (of watt als abs), n = naam, free = vrij
const B = (d, p0, p1 = p0, n = '') => ({ d, p0, p1, n });
const rep = (k, ...bl) => Array.from({ length: k }, (_, i) => bl.map(b => ({ ...b, n: b.n && b.n + ' ' + (i + 1) + '/' + k }))).flat();
const ramp = () => { const r = [B(300, 100, 100, 'Opwarmen')]; for (let w = 120; w <= 600; w += 20) r.push(B(60, w, w, 'Ramp ' + w + ' W')); return r; };

export const BUILTIN = [
  { id: 'rustig', name: 'Rustige duurrit', info: 'Lang en gelijkmatig in zone 2. Goed voor je basis.', blocks: [B(300, .5, .65, 'Opwarmen'), B(2100, .66, .66, 'Duur'), B(300, .6, .45, 'Uitbollen')] },
  { id: 'ss', name: 'Sweet spot 3×8', info: 'Drie blokken net onder je drempel. Veel winst voor weinig tijd.', blocks: [B(480, .5, .75, 'Opwarmen'), ...rep(3, B(480, .9, .9, 'Sweet spot'), B(240, .55, .55, 'Herstel')), B(300, .6, .45, 'Uitbollen')] },
  { id: 'vo2', name: 'VO2max 5×3', info: 'Vijf harde blokjes boven je drempel. Zwaar maar kort.', blocks: [B(600, .5, .75, 'Opwarmen'), ...rep(5, B(180, 1.15, 1.15, 'Vol gas'), B(180, .5, .5, 'Herstel')), B(360, .6, .45, 'Uitbollen')] },
  { id: 'sprint', name: 'Sprintjes 8×30 s', info: 'Acht korte sprints met ruim herstel. Explosiviteit.', blocks: [B(600, .5, .75, 'Opwarmen'), ...rep(8, B(30, 1.6, 1.6, 'Sprint'), B(150, .5, .5, 'Herstel')), B(300, .6, .45, 'Uitbollen')] },
  { id: 'ramp', name: 'FTP-test (ramp)', info: 'Elke minuut 20 W zwaarder tot je niet meer kan. Je FTP is 75% van je beste minuut.', abs: true, test: true, blocks: ramp() },
];

/* ---------- .zwo inlezen ---------- */
export function parseZwo(text, fname) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('geen geldig .zwo-bestand');
  const name = doc.querySelector('name')?.textContent.trim() || fname.replace(/\.zwo$/i, '');
  const info = (doc.querySelector('description')?.textContent || '').trim().slice(0, 160);
  const ws = doc.querySelector('workout'); if (!ws) throw new Error('geen <workout> in het bestand');
  const n = (el, a, d = 0) => { const v = parseFloat(el.getAttribute(a)); return isFinite(v) ? v : d; };
  const blocks = [];
  for (const el of ws.children) {
    const t = el.tagName.toLowerCase(), d = n(el, 'Duration');
    if (t === 'warmup') blocks.push(B(d, n(el, 'PowerLow', .5), n(el, 'PowerHigh', .75), 'Opwarmen'));
    else if (t === 'cooldown') blocks.push(B(d, n(el, 'PowerLow', .6), n(el, 'PowerHigh', .45), 'Uitbollen'));
    else if (t === 'ramp') blocks.push(B(d, n(el, 'PowerLow', .6), n(el, 'PowerHigh', .9), 'Oplopend'));
    else if (t === 'steadystate') blocks.push(B(d, n(el, 'Power', .7), n(el, 'Power', .7), 'Blok'));
    else if (t === 'intervalst') blocks.push(...rep(Math.max(1, n(el, 'Repeat', 1)), B(n(el, 'OnDuration'), n(el, 'OnPower', 1), n(el, 'OnPower', 1), 'Interval'), B(n(el, 'OffDuration'), n(el, 'OffPower', .5), n(el, 'OffPower', .5), 'Herstel')));
    else if (t === 'freeride' || t === 'maxeffort') blocks.push({ d, p0: null, p1: null, n: t === 'maxeffort' ? 'Alles geven' : 'Vrij', free: true });
  }
  const ok = blocks.filter(b => b.d > 0); if (!ok.length) throw new Error('geen blokken gevonden');
  return { id: 'zwo-' + Date.now(), name, info: info || 'Geïmporteerd uit ' + fname, blocks: ok, own: true };
}

/* ---------- lopende training ---------- */
export const wo = { cur: null, t: 0, bi: 0, inBlock: 0, best60: 0, win: [], lowFor: 0 };
export const allWorkouts = () => [...BUILTIN, ...store.get('zwo', [])];
const total = w => w.blocks.reduce((a, b) => a + b.d, 0);
const watt = (w, b, f) => b.free ? null : (w.abs ? 1 : cfg.ftp) * (b.p0 + (b.p1 - b.p0) * f);

export function startWorkout(id) {
  const w = allWorkouts().find(x => x.id === id); if (!w) return;
  Object.assign(wo, { cur: w, t: 0, bi: 0, inBlock: 0, best60: 0, win: [], lowFor: 0, lastBeep: -1 });
  beep(0); say(w.name + '. Eerste blok: ' + durTxt(w.blocks[0].d) + '.', 2); toast('Training gestart: ' + w.name + '. De klok loopt als je fietst.', 4000);
  document.body.classList.add('wo'); drawWoBase(); renderWorkouts();
}
export function stopWorkout(msg = true) {
  if (!wo.cur) return; const w = wo.cur; wo.cur = null; document.body.classList.remove('wo'); $('pw').classList.remove('lo', 'ok', 'hi');
  if (hasControl() && cfg.erg) sendPower(null);
  if (w.test) testResult(); else if (msg) toast('Training gestopt.', 2500);
  renderWorkouts();
}
function testResult() {
  if (wo.best60 < 80) return toast('FTP-test gestopt voor er genoeg gegevens waren.', 4000);
  const ftp = Math.round(wo.best60 * .75);
  toast('FTP-test klaar: beste minuut ' + Math.round(wo.best60) + ' W, je FTP is ongeveer ' + ftp + ' W. Opgeslagen.', 9000);
  flag('ftp'); cfg.ftp = ftp; store.set('ftp', ftp); if ($('iFtp')) $('iFtp').value = ftp;
}
// elke frame tijdens het fietsen
export function tickWorkout(dt) {
  const w = wo.cur; if (!w) return;
  wo.t += dt; wo.inBlock += dt;
  // beste minuut bijhouden (voor de FTP-test)
  wo.win.push([wo.t, live.power]); while (wo.win.length && wo.win[0][0] < wo.t - 60) wo.win.shift();
  if (wo.t > 60) wo.best60 = Math.max(wo.best60, wo.win.reduce((a, b) => a + b[1], 0) / wo.win.length);
  let b = w.blocks[wo.bi];
  // aftellen met piepjes
  const left = b.d - wo.inBlock, sec = Math.ceil(left);
  if (sec <= 3 && sec >= 1 && sec !== wo.lastBeep) { wo.lastBeep = sec; beep(1); }
  if (wo.inBlock >= b.d) {
    wo.inBlock -= b.d; wo.bi++; wo.lastBeep = -1;
    if (wo.bi >= w.blocks.length) { toast('Training klaar! Goed gedaan.', 6000); say('Training klaar. Goed gedaan!', 2); beep(2); flag('wo'); return stopWorkout(false); }
    b = w.blocks[wo.bi]; beep(2);
    say((b.n ? b.n.replace(/ (\d+)\/(\d+)$/, ', $1 van $2') + '. ' : '') + durTxt(b.d) + (b.free ? ' vrij rijden.' : ' op ' + Math.round(watt(w, b, 0)) + ' watt.'), 2);
  }
  const tgt = watt(w, b, wo.inBlock / b.d);
  // ramp-test: stoppen als je 15 s ver onder het doel zit
  if (w.test && wo.bi > 0) { wo.lowFor = live.power < tgt * .7 ? wo.lowFor + dt : 0; if (wo.lowFor > 15) return stopWorkout(false); }
  if (tgt != null) {
    if (live.demo) setDemoAbs(tgt);
    if (hasControl() && cfg.erg) sendPower(tgt);
  }
}
export function workoutTarget() { const w = wo.cur; if (!w) return null; const b = w.blocks[wo.bi]; return b ? watt(w, b, wo.inBlock / b.d) : null; }

/* ---------- HUD ---------- */
let base = null;
function drawWoBase() {
  const c = $('woC'); const w = c.clientWidth, h = c.clientHeight; if (!w) return; const dpr = Math.min(devicePixelRatio, 2);
  c.width = w * dpr; c.height = h * dpr; base = { w, h, dpr };
}
export function updateWorkoutHUD(p3) {
  const w = wo.cur; if (!w) return;
  if (!base || !base.w) drawWoBase(); if (!base.w) return;
  const b = w.blocks[wo.bi], nb = w.blocks[wo.bi + 1], tgt = workoutTarget();
  $('woN').textContent = (b.n || 'Blok') + ' · ' + w.name;
  $('woT').textContent = tgt == null ? 'vrij' : Math.round(tgt) + ' W';
  $('woL').textContent = mmss(b.d - wo.inBlock);
  $('woNext').textContent = nb ? 'Daarna ' + mmss(nb.d) + (nb.free ? ' vrij' : ' op ' + Math.round(watt(w, nb, 0)) + ' W') : 'Laatste blok';
  $('woTot').textContent = mmss(wo.t) + ' / ' + mmss(total(w));
  const pw = $('pw'); pw.classList.remove('lo', 'ok', 'hi');
  if (tgt != null) pw.classList.add(p3 < tgt * .93 ? 'lo' : p3 > tgt * 1.07 ? 'hi' : 'ok');
  // balkjes
  const { w: W, h: H, dpr } = base, x = $('woC').getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, H);
  const T = total(w), mx = Math.max(...w.blocks.map(k => k.free ? 0 : Math.max(watt(w, k, 0), watt(w, k, 1)))) * 1.05 || 1;
  let t0 = 0;
  for (const k of w.blocks) {
    const xa = t0 / T * W, xb = (t0 + k.d) / T * W, f = k.free ? .5 * mx : null;
    const ya = H - (f ?? watt(w, k, 0)) / mx * H, yb = H - (f ?? watt(w, k, 1)) / mx * H;
    x.fillStyle = k.free ? 'rgba(255,255,255,.25)' : zoneColor((w.abs ? watt(w, k, .5) / cfg.ftp : (k.p0 + k.p1) / 2));
    x.globalAlpha = t0 + k.d <= wo.t ? .45 : 1;
    x.beginPath(); x.moveTo(xa, H); x.lineTo(xa, ya); x.lineTo(xb, yb); x.lineTo(xb, H); x.closePath(); x.fill(); t0 += k.d;
  }
  x.globalAlpha = 1; const px = wo.t / T * W; x.fillStyle = '#fff'; x.fillRect(px - 1, 0, 2, H);
}
export function zoneColor(f) { return f < .6 ? '#8a96a3' : f < .76 ? '#2f8fd8' : f < .9 ? '#3cc85a' : f < 1.05 ? '#f2c218' : f < 1.2 ? '#ff7a1a' : '#e8344a'; }

/* ---------- lijst in het menu ---------- */
export function renderWorkouts() {
  const el = $('woList'); if (!el) return;
  el.innerHTML = allWorkouts().map(w => {
    const T = total(w), avg = w.abs ? null : w.blocks.reduce((a, b) => a + (b.free ? .6 : (b.p0 + b.p1) / 2) * b.d, 0) / T;
    const bars = w.blocks.map(b => `<i style="flex:${b.d};height:${b.free ? 50 : Math.min(100, (w.abs ? (b.p0 / 600) : (b.p0 + b.p1) / 2 / 1.7) * 100).toFixed(0)}%;background:${b.free ? '#556' : zoneColor(w.abs ? b.p0 / cfg.ftp : (b.p0 + b.p1) / 2)}"></i>`).join('');
    const on = wo.cur && wo.cur.id === w.id;
    return `<div class="wo${on ? ' on' : ''}"><div><b>${esc(w.name)}</b><span>${Math.round(T / 60)} min${avg ? ' · gemiddeld ' + Math.round(avg * cfg.ftp) + ' W' : ''} · ${esc(w.info)}</span><div class="bars">${bars}</div></div>
      <button data-wo="${esc(w.id)}" class="${on ? '' : 'pri'}">${on ? 'Stop' : 'Start'}</button>${w.own ? `<button data-del="${esc(w.id)}" title="Verwijderen">✕</button>` : ''}</div>`;
  }).join('');
  el.querySelectorAll('[data-wo]').forEach(b => b.onclick = () => { const id = b.dataset.wo; if (wo.cur && wo.cur.id === id) stopWorkout(); else { if (wo.cur) stopWorkout(false); startWorkout(id); $('dlg').close(); } });
  el.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { if (!confirm('Deze training verwijderen?')) return; store.set('zwo', store.get('zwo', []).filter(w => w.id !== b.dataset.del)); renderWorkouts(); });
}
export async function importZwo(files) {
  const own = store.get('zwo', []); let n = 0;
  for (const f of files) { try { own.push(parseZwo(await f.text(), f.name)); n++; } catch (e) { toast(f.name + ': ' + e.message, 6000); } }
  store.set('zwo', own); renderWorkouts(); if (n) toast(n + ' training' + (n > 1 ? 'en' : '') + ' toegevoegd.', 3000);
}
addEventListener('resize', () => { base = null; });

/* ---------- piepjes ---------- */
let ac = null;
function beep(kind) {
  try {
    ac = ac || new AudioContext(); if (ac.state === 'suspended') ac.resume();
    const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime, d = kind === 2 ? .45 : .12;
    o.frequency.value = kind === 2 ? 1320 : 880; o.type = 'sine';
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.25, t + .01); g.gain.exponentialRampToValueAtTime(.001, t + d);
    o.connect(g).connect(ac.destination); o.start(t); o.stop(t + d + .05);
  } catch (e) { }
}
