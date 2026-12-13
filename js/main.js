// Cyclecircle hoofdprogramma
import * as THREE from 'three';
import { $, fmt, log, toast, setChip, store, live, cfg, estPower } from './state.js';
import { bt, connectBike, connectHR, sendGrade, demoTick, setDemoTarget } from './ble.js';
import { ROUTES, procRoute, cityRoute, at, gradeAt, idxAt } from './route.js';
import { renderer, scene, cam, sun, followSun, clearWorld, buildProcWorld, buildCity, buildRider, animRider } from './world.js';
import { spLogin, spLogout, spHandleRedirect, spPoll, spToggle, spNext, spPrev, spPlaylists, spConnected } from './spotify.js';

let googleMod = null; // wordt pas geladen als je Google 3D kiest
const WORLDS = [
  { id: 3, name: 'Sint-Truiden', info: 'Eigen 3D-stad · 6 km · vlak' },
  { id: 4, name: 'Sint-Truiden Google 3D', info: 'Fotorealistisch · eigen sleutel nodig' },
  ...ROUTES.map((r, i) => ({ id: i, name: r.name, info: ['Glooiend · 8 km', 'Vlak · 6 km', 'Bergen · 10 km'][i] })),
];

let route = null, dist = 0, speed = 0, pedal = 0, camYaw = null, riding = false, elapsed = 0, rideStart = 0, climb = 0, lastY = null;
let energy = 0, gOff = null, gOffT = 0;
const rider = buildRider(); scene.add(rider);

/* ---------- wereld laden ---------- */
let cityData = null;
async function loadCity() {
  if (cityData) return cityData;
  const res = await fetch('sinttruiden.json'); if (!res.ok) throw new Error('kaartdata niet gevonden (' + res.status + ')');
  const total = +res.headers.get('Content-Length') || 1150000; const rd = res.body.getReader(); let got = 0; const chunks = [];
  for (; ;) { const { done, value } = await rd.read(); if (done) break; chunks.push(value); got += value.length; showLoad('Sint-Truiden laden… ' + Math.min(99, Math.round(got / total * 100)) + '%'); }
  const buf = new Uint8Array(got); let o = 0; for (const c of chunks) { buf.set(c, o); o += c.length; }
  return cityData = JSON.parse(new TextDecoder().decode(buf));
}
function showLoad(t) { const el = $('load'); if (t) { el.textContent = t; el.classList.add('show'); } else el.classList.remove('show'); }
const tick = () => new Promise(r => setTimeout(r, 30));

async function setWorld(id) {
  cfg.route = id; store.set('route', id); renderWorlds();
  if (googleMod) googleMod.stopGoogle(scene);
  sun.castShadow = renderer.shadowMap.enabled;
  try {
    if (id === 3 || id === 4) {
      const d = await loadCity();
      if (id === 4) {
        if (!cfg.gkey) { toast('Vul eerst je Google-sleutel in bij Wereld.', 6000); return setWorld(3); }
        showLoad('Google 3D laden…'); await tick();
        googleMod = googleMod || await import('./google.js');
        clearWorld();
        const base = cityRoute(d);
        const pts = googleMod.startGoogle(scene, cam, renderer, cfg.gkey, base);
        route = cityRoute({ ...d, pts: d.pts.map((p, i) => [pts[i][0], pts[i][1], p[2]]) });
        route.google = true; route.groundAt = () => null; sun.castShadow = false; gOff = null;
        scene.fog.near = 600; scene.fog.far = 6000;
      } else {
        showLoad('Stad opbouwen…'); await tick();
        route = cityRoute(d); buildCity(route);
      }
      $('credit').textContent = id === 4 ? 'Google' : d.credit;
    } else {
      showLoad('Parcours opbouwen…'); await tick();
      route = procRoute(id); buildProcWorld(route); $('credit').textContent = '';
    }
  } catch (e) {
    log('Wereld laden mislukt: ' + e.message); toast('Wereld laden mislukt: ' + e.message, 8000);
    if (id !== 0) return setWorld(0);
  }
  showLoad('');
  dist = rideStart = route.start || 0; speed = 0; camYaw = null; lastY = null; climb = 0; elapsed = 0; energy = 0;
  $('street').classList.toggle('show', !!route.names);
  drawProfileBase(); drawMiniBase();
}

/* ---------- fysica ---------- */
function physics(dt) {
  const P = live.power, g = gradeAt(route, dist), m = cfg.weight + cfg.bike, G = 9.81, crr = .0045, cda = .32, rho = 1.2;
  const th = Math.atan(g), v = Math.max(speed, .6);
  const F = P / v - .5 * rho * cda * speed * speed - m * G * (crr * Math.cos(th) + Math.sin(th));
  speed = Math.max(0, speed + F / (m + 1.5) * dt);
  if (P < 1 && speed < .3) speed = 0;
  dist += speed * dt; energy += P * dt;
  const y = at(route, dist).y; if (lastY != null && y > lastY) climb += y - lastY; lastY = y;
}

/* ---------- HUD ---------- */
const pHist = [];
function gradeColor(g) { return g < -2 ? 'rgba(40,140,220,.7)' : g < 2 ? '' : g < 5 ? 'rgba(220,170,20,.75)' : g < 8 ? 'rgba(240,110,20,.8)' : 'rgba(220,40,50,.85)'; }
function updateHUD() {
  const now = performance.now();
  pHist.push(live.power); if (pHist.length > 12) pHist.shift();
  const p3 = pHist.reduce((a, b) => a + b, 0) / pHist.length;
  $('vP').textContent = Math.round(p3);
  $('vWkg').textContent = fmt(p3 / cfg.weight, 1);
  $('vAvg').textContent = 'gem. ' + (elapsed > 1 ? Math.round(energy / elapsed) : 0) + ' W';
  $('vC').textContent = Math.round(live.cadence);
  $('vH').textContent = live.hr && now - live.hrAt < 6000 ? live.hr : '--';
  $('vS').textContent = fmt(speed * 3.6, 1);
  const s = Math.floor(elapsed), hh = Math.floor(s / 3600), mm = Math.floor(s / 60) % 60, ss = s % 60;
  $('vT').textContent = (hh ? hh + ':' + String(mm).padStart(2, '0') : mm) + ':' + String(ss).padStart(2, '0');
  $('vD').textContent = fmt(Math.max(0, dist - rideStart) / 1000, 2);
  $('vUp').textContent = Math.round(climb);
  const g = gradeAt(route, dist) * 100;
  $('vG').textContent = fmt(g, 1); $('grade').style.background = gradeColor(g);
  if (route.names) $('street').textContent = route.names[idxAt(route, dist)] || route.name;
}

/* ---------- hoogteprofiel en minikaart ---------- */
const prof = $('prof'), mini = $('mini'); let profB = null, miniB = null;
function prepCanvas(c) { const w = c.clientWidth, h = c.clientHeight, dpr = Math.min(devicePixelRatio, 2); c.width = w * dpr; c.height = h * dpr; const x = c.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); return { x, w, h, dpr }; }
function drawProfileBase() {
  if (!route || !prof.clientWidth) return;
  const { w, h, dpr } = prepCanvas(prof);
  const lo = Math.min(...route.h), hi = Math.max(...route.h) + .001, pad = 8;
  const Y = y => h - pad - (y - lo) / (hi - lo) * (h - 2 * pad - 16);
  const pts = []; for (let i = 0; i <= 300; i++) { const a = at(route, i / 300 * route.len); pts.push([i / 300 * w, Y(a.y)]); }
  profB = { w, h, dpr, Y, pts, lo, hi };
}
function drawProfile() {
  if (!profB) return; const { w, h, dpr, pts } = profB; const x = prof.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, h);
  const d = ((dist % route.len) + route.len) % route.len, px = d / route.len * w;
  const path = () => { x.beginPath(); x.moveTo(0, h); pts.forEach(p => x.lineTo(p[0], p[1])); x.lineTo(w, h); x.closePath(); };
  path(); x.fillStyle = 'rgba(255,255,255,.14)'; x.fill();
  x.save(); x.beginPath(); x.rect(0, 0, px, h); x.clip(); path(); const gr = x.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, 'rgba(255,106,19,.9)'); gr.addColorStop(1, 'rgba(255,106,19,.25)'); x.fillStyle = gr; x.fill(); x.restore();
  const py = profB.Y(at(route, d).y);
  x.fillStyle = '#fff'; x.beginPath(); x.arc(px, py, 5, 0, 7); x.fill();
  x.fillStyle = 'rgba(255,255,255,.8)'; x.font = '600 12px Inter,sans-serif';
  x.fillText(route.name + ' · ' + fmt(route.len / 1000, 1) + ' km · ' + Math.round(route.climb) + ' hm', 10, 16);
  const left = route.len - d; x.textAlign = 'right'; x.fillText('nog ' + fmt(left / 1000, 1) + ' km in deze ronde', w - 10, 16); x.textAlign = 'left';
}
function drawMiniBase() {
  if (!route || !mini.clientWidth) return;
  const { w, h, dpr } = prepCanvas(mini);
  let a = 1e9, b = -1e9, c = 1e9, e = -1e9; for (const p of route.pts) { a = Math.min(a, p[0]); b = Math.max(b, p[0]); c = Math.min(c, p[1]); e = Math.max(e, p[1]); }
  const sc = Math.min((w - 20) / (b - a), (h - 20) / (e - c)), ox = (w - (b - a) * sc) / 2, oz = (h - (e - c) * sc) / 2;
  miniB = { w, h, dpr, M: (px, pz) => [ox + (px - a) * sc, oz + (pz - c) * sc] };
}
function drawMini() {
  if (!miniB) return; const { w, h, dpr, M } = miniB; const x = mini.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, h);
  if (route.city && !route.google) { x.strokeStyle = 'rgba(255,255,255,.13)'; x.lineWidth = 1; x.beginPath(); for (const rd of route.city.roads) rd.p.forEach((p, i) => { const [u, v] = M(p[0], p[1]); i ? x.lineTo(u, v) : x.moveTo(u, v); }); x.stroke(); }
  x.lineJoin = 'round'; x.strokeStyle = 'rgba(255,255,255,.35)'; x.lineWidth = 4; x.beginPath(); route.pts.forEach((p, i) => { const [u, v] = M(p[0], p[1]); i ? x.lineTo(u, v) : x.moveTo(u, v); }); x.closePath(); x.stroke();
  const n = idxAt(route, dist); x.strokeStyle = '#ff6a13'; x.lineWidth = 4; x.beginPath(); for (let i = 0; i <= n; i += 2) { const [u, v] = M(route.pts[i][0], route.pts[i][1]); i ? x.lineTo(u, v) : x.moveTo(u, v); } x.stroke();
  const p = at(route, dist), [u, v] = M(p.x, p.z); x.fillStyle = '#fff'; x.strokeStyle = '#0b1620'; x.lineWidth = 3; x.beginPath(); x.arc(u, v, 6, 0, 7); x.fill(); x.stroke();
}

/* ---------- hoofdlus ---------- */
function resize() { renderer.setSize(innerWidth, innerHeight, false); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); drawProfileBase(); drawMiniBase(); }
addEventListener('resize', resize);
let last = performance.now(), uiT = 0, spT = 0; const t0 = last;
const Q = new THREE.Quaternion(), E = new THREE.Euler();
function frame(now) {
  requestAnimationFrame(frame);
  if (!route) return;
  const dt = Math.min(.1, (now - last) / 1000); last = now; const t = (now - t0) / 1000;
  if (live.demo) demoTick(dt, t);
  if (!live.hasPower && live.cadAt) live.power = estPower(live.cadence);
  if (!live.demo && now - live.cadAt > 4000) { live.cadence = 0; if (!live.hasPower) live.power = 0; }
  if (!live.demo && live.hasPower && now - live.powerAt > 4000) live.power = 0;
  if (riding) { physics(dt); elapsed += dt; }

  // renner
  const a = at(route, dist), b = at(route, dist + 4), yaw = Math.atan2(b.x - a.x, b.z - a.z), g = gradeAt(route, dist);
  let y = a.y;
  if (route.google) {
    if (now - gOffT > 150) { gOffT = now; const gy = googleMod.googleGround(a.x, a.z); if (gy != null) { const tgt = gy - a.y; gOff = gOff == null ? tgt : gOff + (tgt - gOff) * .25; } }
    y = a.y + (gOff ?? 0);
    if (gOff == null) showLoad('Google 3D laden…'); else if ($('load').textContent.startsWith('Google')) showLoad('');
  }
  rider.position.set(a.x, y + .18, a.z);
  E.set(-Math.atan(g), yaw, 0, 'YXZ'); rider.quaternion.setFromEuler(E);
  pedal += (live.cadence / 60) * 6.283 * dt * (riding ? 1 : 0);
  animRider(rider, pedal, speed / .35 * dt);

  // camera achter de renner
  if (camYaw == null) camYaw = yaw;
  let dy = yaw - camYaw; while (dy > Math.PI) dy -= 6.283; while (dy < -Math.PI) dy += 6.283; camYaw += dy * Math.min(1, dt * 2.2);
  const cd = route.city ? 5.2 : 6.5, ch = route.city ? 2.4 : 2.3;
  const back = at(route, dist - cd);
  cam.position.set(a.x - Math.sin(camYaw) * cd, Math.max(back.y, a.y) + (y - a.y) + ch, a.z - Math.cos(camYaw) * cd);
  const ahead = at(route, dist + 14); cam.lookAt(ahead.x, ahead.y + (y - a.y) + 1.1, ahead.z);
  followSun(rider.position);
  if (route.google) googleMod.updateGoogle(cam, renderer);
  renderer.render(scene, cam);

  if (now - uiT > 250) { uiT = now; updateHUD(); drawProfile(); drawMini(); sendGrade(g * 100); if (route.google) $('credit').textContent = googleMod.googleCredits(); }
  if (spConnected() && now - spT > 5000) { spT = now; spPoll(); }
}

/* ---------- bediening ---------- */
function setRiding(on) { riding = on; const b = $('bPause'); b.textContent = on ? 'Pauze' : (elapsed > 0 ? 'Verder' : 'Start'); b.classList.toggle('paused', !on); if (on) wake(); }
let wl = null; async function wake() { try { if (!wl && navigator.wakeLock) { wl = await navigator.wakeLock.request('screen'); wl.addEventListener('release', () => wl = null); } } catch (e) { } }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && riding) wake(); });

$('bPause').onclick = () => setRiding(!riding);
$('bMenu').onclick = () => $('dlg').showModal();
$('cClose').onclick = () => $('dlg').close();
document.querySelectorAll('.tab').forEach(t => t.onclick = () => {
  document.querySelectorAll('.tab').forEach(x => x.classList.toggle('on', x === t));
  document.querySelectorAll('.pane').forEach(p => p.classList.toggle('on', p.id === t.dataset.t));
});
bt.onConnected = () => { $('demo').classList.remove('show'); $('dlg').close(); if (!riding) setRiding(true); };
$('cBike').onclick = () => connectBike(false);
$('cBikeAll').onclick = () => connectBike(true);
$('cHr').onclick = connectHR;
$('cDemo').onclick = () => { live.demo = true; live.src = 'demo'; $('demo').classList.add('show'); setChip('sBike', 'on', 'Demomodus'); $('dlg').close(); if (!riding) setRiding(true); };
$('dMinus').onclick = () => setDemoTarget(-20);
$('dPlus').onclick = () => setDemoTarget(20);

function renderWorlds() {
  $('worlds').innerHTML = WORLDS.map(w => `<button class="world${w.id === cfg.route ? ' on' : ''}" data-id="${w.id}"><b>${w.name}</b><span>${w.info}</span></button>`).join('');
  $('worlds').querySelectorAll('.world').forEach(b => b.onclick = () => { $('dlg').close(); setRiding(false); setWorld(+b.dataset.id); });
}
$('iKey').value = cfg.gkey; $('iKey').onchange = e => { cfg.gkey = e.target.value.trim(); store.set('gkey', cfg.gkey); };
$('iW').value = cfg.weight; $('iW').onchange = e => { cfg.weight = Math.min(150, Math.max(35, +e.target.value || 76)); store.set('weight', cfg.weight); };
$('iLvl').value = cfg.lvl; $('iLvl').onchange = e => { cfg.lvl = Math.min(10, Math.max(1, +e.target.value || 5)); store.set('lvl', cfg.lvl); };
$('iSim').checked = cfg.sim; $('iSim').onchange = e => { cfg.sim = e.target.checked; store.set('sim', cfg.sim); };
$('iQ').value = cfg.quality; $('iQ').onchange = e => { store.set('quality', e.target.value); location.reload(); };
$('cFull').onclick = async () => { try { document.fullscreenElement ? await document.exitFullscreen() : await document.documentElement.requestFullscreen(); } catch (e) { toast('Volledig scherm is hier niet toegestaan.', 2500); } };

// Spotify
$('spRedir').textContent = location.origin + location.pathname;
$('iSp').value = cfg.spClient; $('iSp').onchange = e => { cfg.spClient = e.target.value.trim(); store.set('spClient', cfg.spClient); };
$('cSp').onclick = spLogin;
$('cSpOut').onclick = spLogout;
$('mPlay').onclick = spToggle; $('mNext').onclick = spNext; $('mPrev').onclick = spPrev;
$('mList').onclick = () => { $('plDlg').showModal(); spPlaylists(); };
$('plClose').onclick = () => $('plDlg').close();

/* ---------- start ---------- */
(async () => {
  await spHandleRedirect();
  resize(); renderWorlds();
  const qs = new URLSearchParams(location.search);
  if (qs.has('world')) cfg.route = +qs.get('world');
  await setWorld(cfg.route);
  if (qs.has('at')) dist = rideStart = (route.start || 0) + +qs.get('at');
  if (qs.has('demo')) $('cDemo').onclick();
  requestAnimationFrame(frame);
  if (spConnected()) spPoll();
  if (!store.get('seen2', false) && !qs.has('nodlg')) { store.set('seen2', true); $('dlg').showModal(); }
  log(navigator.bluetooth ? 'Web Bluetooth beschikbaar' : 'Web Bluetooth niet beschikbaar in deze browser');
})();
