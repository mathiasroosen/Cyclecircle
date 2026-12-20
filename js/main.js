// Cyclecircle hoofdprogramma
import * as THREE from 'three';
import { $, fmt, log, toast, setChip, store, live, cfg, estPower, SP_CLIENT } from './state.js';
import { bt, connectBike, connectHR, sendGrade, demoTick, setDemoTarget } from './ble.js';
import { ROUTES, procRoute, cityRoute, netRoute, at, gradeAt, idxAt } from './route.js';
import { FreeRide } from './free.js';
import { CLIMBS, CLIMB_ID, MY_ID, myRoutes, routeDef, climbRoute, profileStats } from './climbs.js';
import { openBuilder, initBuilder } from './builder.js';
import { say, kmTxt, dutchVoices, whenVoices, setVoice, currentVoice } from './voice.js';
import { amb, setAmbience, applyAmbience, rememberFog, updateAmbience, setWxOrigin } from './weather.js';
import { startOrtho, updateOrtho, stopOrtho, orthoCredit, orthoName } from './ortho.js';
import { startMly, updateMly, stopMly } from './mapillary.js';
import { startSplats, stopSplats, splatTick } from './splats.js';
import { SPLATS } from './splatdata.js';
import { zoneColor } from './workout.js';
import { wo, tickWorkout, updateWorkoutHUD, renderWorkouts, importZwo, startWorkout, stopWorkout, allWorkouts } from './workout.js';
import { game, resetGame, tickGame, ghostLap, ghostGap } from './game.js';
import { rec, startRide, sample, saveCur, finishRide, renderRides, toLatLon, ridesUI, discardRide } from './rides.js';
import { afterRide, showSummary, showLevel, renderBadges } from './summary.js';
import { renderer, scene, cam, sun, followSun, clearWorld, buildProcWorld, buildCity, buildRider, animRider, leanRider } from './world.js';
import * as W from './world.js';
import { buildStadium, updateStadium, stadiumDist, hasStadium, tickMatch, scoreText, match, audio, setMatchMinute } from './stayen.js';
import { fixtures, liveMatch, fixtureText } from './matchday.js';
import { spLogin, spLogout, spHandleRedirect, spPoll, spToggle, spNext, spPrev, spPlaylists, spConnected } from './spotify.js';
const aMin = a => { let m = Infinity; for (const v of a) if (v < m) m = v; return m; }, aMax = a => { let m = -Infinity; for (const v of a) if (v > m) m = v; return m; }; // geen spread: lange lijsten laten de stack overlopen

let googleMod = null; // wordt pas geladen als je Google 3D kiest
const OWN = { 4: 3, 6: 5, 8: 7, 10: 9, 12: 11, 14: 13, 16: 15, 18: 17, 20: 19, 22: 21 };
async function loadGoogle() {
  const m = await import('./google.js');
  m.google.onFail = err => {
    if (m.google.failed) return; m.google.failed = true;
    const own = OWN[cfg.route]; toast('Google 3D laadt niet (' + ((err && err.message) || 'geen verbinding') + '). Je rijdt verder in de eigen 3D-wereld.', 7000);
    if (own != null) setWorld(own);
  };
  return m;
}
const WORLDS = [
  { id: 4, name: 'Sint-Truiden Google 3D', info: 'Fotorealistisch · 7 km · langs Stayen', file: 'sinttruiden.json', google: true },
  { id: 3, name: 'Sint-Truiden', info: 'Eigen 3D-stad · 7 km · langs Stayen', file: 'sinttruiden.json' },
  { id: 5, name: 'Haspengouw-rit', info: 'Eigen 3D · 45 km · Borgloon, Heers, Gingelom', file: 'haspengouw.json' },
  { id: 6, name: 'Haspengouw Google 3D', info: 'Fotorealistisch · 45 km · tot 10% klimmen', file: 'haspengouw.json', google: true },
  { id: 11, name: 'Mont Ventoux', info: 'Eigen 3D · 54 km · Bédoin–top–Malaucène · 1580 hm', file: 'ventoux.json' },
  { id: 12, name: 'Mont Ventoux Google 3D', info: 'Fotorealistisch · 54 km · de Reus van de Provence', file: 'ventoux.json', google: true },
  { id: 13, name: 'Ronde van Vlaanderen', info: 'Eigen 3D · 35 km · Oude Kwaremont, Paterberg, Koppenberg', file: 'ronde.json' },
  { id: 14, name: 'Ronde Google 3D', info: 'Fotorealistisch · 35 km · kasseien en hellingen', file: 'ronde.json', google: true },
  { id: 9, name: 'Tongeren-rit', info: 'Eigen 3D · 50 km · via Borgloon naar Tongeren', file: 'tongeren.json' },
  { id: 10, name: 'Tongeren Google 3D', info: 'Fotorealistisch · 50 km · Basiliek en Grote Markt', file: 'tongeren.json', google: true },
  { id: 15, name: 'Muur van Geraardsbergen', info: 'Eigen 3D · 2,2 km · Markt, Oudenberg, Kapelmuur', file: 'muur.json' },
  { id: 16, name: 'Muur Google 3D', info: 'Fotorealistisch · 2,2 km', file: 'muur.json', google: true },
  { id: 17, name: 'Mur de Huy', info: 'Eigen 3D · 5,4 km · Chemin des Chapelles', file: 'huy.json' },
  { id: 18, name: 'Mur de Huy Google 3D', info: 'Fotorealistisch · 5,4 km', file: 'huy.json', google: true },
  { id: 19, name: 'La Redoute', info: 'Eigen 3D · 7,3 km · vanuit Remouchamps', file: 'redoute.json' },
  { id: 20, name: 'La Redoute Google 3D', info: 'Fotorealistisch · 7,3 km', file: 'redoute.json', google: true },
  { id: 21, name: 'Cauberg', info: 'Eigen 3D · 6,8 km · Valkenburg', file: 'cauberg.json' },
  { id: 22, name: 'Cauberg Google 3D', info: 'Fotorealistisch · 6,8 km', file: 'cauberg.json', google: true },
  { id: 23, name: 'Passo dello Stelvio', info: 'Echte bergweg · 25 km klim vanuit Prato · 48 bochten · 1850 hm', file: 'stelvio.json' },
  { id: 24, name: 'Stelvio fotoscan (test)', info: 'Gaussian splats uit echte foto\'s · 420 m rond bocht 2 en 3', file: 'stelvio.json', splats: 'stelvio' },
  { id: 7, name: 'Vrij rijden Sint-Truiden', info: 'Eigen 3D · kies zelf je afslagen', file: 'st_vrij.json', free: true },
  { id: 8, name: 'Vrij rijden Google 3D', info: 'Fotorealistisch · kies zelf je afslagen', file: 'st_vrij.json', free: true, google: true },
  ...ROUTES.map((r, i) => ({ id: i, name: r.name, info: ['Glooiend · 8 km', 'Vlak · 6 km', 'Bergen · 10 km'][i] })),
];

// per plaats één kaart, met de keuze eigen 3D of Google 3D
const BASE_PLACES = [
  { n: 'Sint-Truiden', d: 'Stadslus van 7 km langs Stayen', o: [[3, 'Eigen 3D'], [4, 'Google 3D']] },
  { n: 'Haspengouw', d: '45 km door Borgloon, Heers en Gingelom', o: [[5, 'Eigen 3D'], [6, 'Google 3D']] },
  { n: 'Tongeren', d: '50 km via Borgloon naar de Basiliek', o: [[9, 'Eigen 3D'], [10, 'Google 3D']] },
  { n: 'Ronde van Vlaanderen', d: '35 km over Oude Kwaremont, Paterberg en Koppenberg', o: [[13, 'Eigen 3D'], [14, 'Google 3D']] },
  { n: 'Mont Ventoux', d: '54 km, 1580 hoogtemeters vanuit Bédoin', o: [[11, 'Eigen 3D'], [12, 'Google 3D']] },
  { n: 'Vrij rijden', d: 'Kies zelf je afslagen in Sint-Truiden', o: [[7, 'Eigen 3D'], [8, 'Google 3D']] },
  { n: 'Oefenparcours', d: 'Verzonnen lussen, laden meteen', o: ROUTES.map((r, i) => [i, r.name]) },
];
function places() {
  const ci = cfg.route - CLIMB_ID, c = ci >= 0 && ci < CLIMBS.length ? CLIMBS[ci] : null;
  const my = myRoutes(), mine = my.find(r => r.id === cfg.route);
  let md = 'Teken zelf een profiel, verzin er een of laad een GPX van een echte klim';
  if (mine) { const st = profileStats(mine.L, mine.hs); md = fmt(mine.L / 1000, 1) + ' km · ' + Math.round(st.up) + ' hm · max ' + Math.round(st.max) + '%'; }
  return [...BASE_PLACES.slice(0, 5),
    { n: 'Bekende klimmen', wide: true, bg: 'linear-gradient(135deg,#3b4652,#6d7f8f 55%,#e9eef2)', d: c ? c.n + ' vanuit ' + c.from + ' · ' + fmt(c.L / 1000, 1) + ' km · ' + c.up + ' hm · gemiddeld ' + fmt(c.up / c.L * 100, 1) + '%' : 'Alpen, Pyreneeën, Giro en de Vlaamse en Waalse muren, als klim met afdaling', o: CLIMBS.map((c, i) => [CLIMB_ID + i, c.k]) },
    { n: 'Klassiekers op echte wegen', wide: true, bg: 'linear-gradient(135deg,#5a3a24,#a8673f 55%,#f1d9a8)', d: 'Echte straten en gebouwen met gevelfoto\'s: Muur van Geraardsbergen, Mur de Huy, La Redoute en Cauberg', o: [[15, 'Muur'], [16, 'Muur G3D'], [17, 'Huy'], [18, 'Huy G3D'], [19, 'Redoute'], [20, 'Redoute G3D'], [21, 'Cauberg'], [22, 'Cauberg G3D']] },
    { n: 'Echte bergen', wide: true, bg: 'linear-gradient(135deg,#27313b,#5b6f7c 50%,#f4f7f9)', d: 'Uit open LiDAR-data en luchtfoto\'s: elke bocht, elke boom en elk procent zoals in het echt. Passo dello Stelvio vanuit Prato, 48 haarspeldbochten tot 2757 m', o: [[23, 'Stelvio'], [24, 'Fotoscan (test)']] },
    { n: 'Mijn routes', wide: true, bg: 'linear-gradient(135deg,#40205a,#8a3f8f 55%,#ff9f5a)', d: md, o: my.map(r => [r.id, r.name]), act: [['new', '+ Nieuwe route'], ...(mine ? [['edit', 'Bewerken']] : [])] },
    ...BASE_PLACES.slice(5)];
}
function placeCard(pl, cls, bg) {
  const on = pl.o.some(o => o[0] === cfg.route);
  return `<div class="${cls}${on ? ' on' : ''}${pl.wide ? ' wide' : ''}"${bg ? ` style="--bg:${bg}"` : ''}><b>${esc(pl.n)}</b><span>${esc(pl.d)}</span><div class="seg${pl.o.length + (pl.act || []).length > 3 ? ' wrap' : ''}">${pl.o.map(([id, l]) => `<button data-id="${id}"${id === cfg.route ? ' class="on" aria-pressed="true"' : ''}>${esc(l)}</button>`).join('')}${(pl.act || []).map(([a, l]) => `<button data-act="${a}" class="act">${l}</button>`).join('')}</div></div>`;
}
function builderAct(a, after) {
  openBuilder(a === 'edit' ? cfg.route : null, async id => { if (id == null) { after(); return; } setRiding(false); await setWorld(id); after(); });
}


let route = null, dist = 0, speed = 0, pedal = 0, camYaw = null, riding = false, elapsed = 0, rideStart = 0, climb = 0, lastY = null;
let energy = 0, gOff = null, gOffT = 0, gStartT = 0, free = null;
const KITS = { kanarie: [0xffd400, 0x0a3d91, 0x0a3d91], oranje: [0xff6a13, 0x0b1620, 0x111318], wit: [0xf4f4f4, 0xd7263d, 0xd7263d], zwart: [0x15181c, 0xffd400, 0xffd400], blauw: [0x0c8fd6, 0xffffff, 0xff6a13] };
let rider = buildRider(...(KITS[store.get('kit', 'kanarie')] || KITS.kanarie)); scene.add(rider);
// Meerijders (pace partners) met vast vermogen per kg
const BOTS = [{ name: 'Kanarie', wkg: 2.2, c: 0xffd400, c2: 0x0a3d91 }, { name: 'Haspengouwer', wkg: 2.8, c: 0xd7263d, c2: 0xffffff }, { name: 'Borgloonse Bergkoning', wkg: 3.5, c: 0x1b1b1b, c2: 0xffd400 }];
function nameTag(text) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64; const x = c.getContext('2d');
  x.fillStyle = 'rgba(9,17,25,.75)'; x.beginPath(); x.roundRect(4, 8, 248, 48, 24); x.fill(); x.fillStyle = '#fff'; x.font = '600 24px Inter,sans-serif'; x.textAlign = 'center'; x.fillText(text, 128, 41);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true })); s.scale.set(2.6, .65, 1); s.position.y = 2.2; s.renderOrder = 5; return s;
}
let botsOn = store.get('bots', true);
// spookrenner van je beste ronde
const ghost = buildRider(0xeaf6ff, 0x9fd8ff); ghost.traverse(o => { if (o.material) { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = .38; o.material.depthWrite = false; o.castShadow = false; } });
ghost.add(nameTag('Spook · je beste ronde')); ghost.visible = false; scene.add(ghost);
const bots = BOTS.map(b => { const m = buildRider(b.c, b.c2); m.add(nameTag(b.name + ' · ' + String(b.wkg).replace('.', ',') + ' W/kg')); scene.add(m); return { ...b, mesh: m, dist: 25, speed: 0, ped: Math.random() * 6, ph: Math.random() * 100 }; });

/* ---------- wereld laden ---------- */
const cityData = {};
async function loadCity(file) {
  if (cityData[file]) return cityData[file];
  const res = await fetch(file); if (!res.ok) throw new Error('kaartdata niet gevonden (' + res.status + ')');
  const total = +res.headers.get('Content-Length') || 1500000; const rd = res.body.getReader(); let got = 0; const chunks = [];
  for (; ;) { const { done, value } = await rd.read(); if (done) break; chunks.push(value); got += value.length; showLoad('Kaart laden… ' + Math.min(99, Math.round(got / total * 100)) + '%'); }
  const buf = new Uint8Array(got); let o = 0; for (const c of chunks) { buf.set(c, o); o += c.length; }
  return cityData[file] = JSON.parse(new TextDecoder().decode(buf));
}
function showLoad(t) {
  const el = $('load');
  if (t) { $('loadT').textContent = t; el.classList.add('show'); el.classList.remove('out'); }
  else if (el.classList.contains('splash')) { el.classList.add('out'); document.body.classList.add('ready'); setTimeout(() => { el.classList.remove('splash', 'out', 'show'); }, 650); }
  else el.classList.remove('show');
}
const tick = () => new Promise(r => setTimeout(r, 30));

// echte luchtfoto's op de grond (instelling Wereld > Luchtfoto's)
function photo(r, d) {
  setWxOrigin(d.o);
  if ((cfg.facades || cfg.mobj) && cfg.mly) startMly(r, d, cfg.mly, { facades: cfg.facades, objects: cfg.mobj, radius: cfg.quality === 'hoog' ? 230 : 170, maxTex: cfg.quality === 'laag' ? 16 : 30, onFail: m => toast('Gevelfoto\'s van Mapillary laden niet (' + m + '). Klopt je token bij Wereld?', 7000) });
  if (!cfg.photo) return;
  startOrtho(r, d, () => toast('Luchtfoto\'s laden niet (geen verbinding?). Je rijdt verder zonder.', 6000));
}
async function setWorld(id) {
  if (rec.cur) await endRide(false);
  stopRace();
  cfg.route = id; store.set('route', id); renderWorlds();
  if (googleMod) googleMod.stopGoogle(scene);
  stopOrtho(); stopMly(); stopSplats(); scanLane = 0;
  sun.castShadow = renderer.shadowMap.enabled;
  try {
    const wd = WORLDS.find(w => w.id === id);
    free = null; $('turns').classList.remove('show'); document.body.classList.remove('turning');
    if (wd && wd.free) {
      const d = await loadCity(wd.file); let net, coords = null;
      if (wd.google) {
        showLoad('Google 3D laden…'); await tick();
        googleMod = googleMod || await loadGoogle();
        clearWorld();
        const flat = googleMod.startGoogle(scene, cam, renderer, cfg.gkey, netRoute(d), cfg.quality);
        coords = []; let k = 0; for (const e of d.edges) { coords.push(e.p.map(() => flat[k++])); }
        net = netRoute(d, coords); sun.castShadow = false; gOff = null; gStartT = 0; googleMod.google.failed = false; scene.fog.near = 900; scene.fog.far = 2500;
        buildStadium(W.world, net, true);
        net.groundAt = (x, z) => { const [q, bi] = net.nearest(x, z, 40); return bi >= 0 ? net.h[bi] : 50; };
      } else {
        showLoad('Stad opbouwen…'); await tick();
        net = netRoute(d); buildCity(net); buildStadium(W.world, net, false); photo(net, d);
      }
      const st = d.starts[Math.min(d.starts.length - 1, store.get('start', 0))];
      free = new FreeRide(d, st.node, net.groundAt, coords);
      route = free.route; route.google = !!wd.google; route.net = net;
      $('credit').textContent = wd.google ? 'Google' : d.credit + (cfg.photo && d.ortho !== 'none' ? ' · ' + orthoName(d.ortho) : '') + ((cfg.facades || cfg.mobj) && cfg.mly ? ' · Mapillary (CC BY-SA)' : '');
    } else if (wd && wd.file) {
      const d = await loadCity(wd.file);
      if (wd.google) {
        if (!cfg.gkey) { toast('Vul eerst je Google-sleutel in bij Wereld.', 6000); return setWorld(3); }
        showLoad('Google 3D laden…'); await tick();
        googleMod = googleMod || await loadGoogle();
        clearWorld();
        const base = cityRoute(d);
        const pts = googleMod.startGoogle(scene, cam, renderer, cfg.gkey, base, cfg.quality, d.o);
        route = cityRoute({ ...d, pts: d.pts.map((p, i) => [pts[i][0], pts[i][1], p[2]]) });
        route.google = true; route.groundAt = () => null; sun.castShadow = false; gOff = null; gStartT = 0; googleMod.google.failed = false;
        scene.fog.near = 900; scene.fog.far = 2500;
        buildStadium(W.world, route, true);
      } else {
        showLoad('Stad opbouwen…'); await tick();
        route = cityRoute(d); buildCity(route); buildStadium(W.world, route, false); photo(route, d);
      }
      $('credit').textContent = wd.google ? 'Google' : d.credit + (cfg.photo && d.ortho !== 'none' ? ' · ' + orthoName(d.ortho) : '') + ((cfg.facades || cfg.mobj) && cfg.mly ? ' · Mapillary (CC BY-SA)' : '');
      if (wd.splats && SPLATS[wd.splats]) {
        const sp = SPLATS[wd.splats];
        route.start = route.s[sp.startIdx] + (sp.startOff || 0); // meteen in het mooiste stuk van de scan
        camMode = 'eerste'; scanLane = sp.lane || 0; // een scan klopt het best vanop ooghoogte, waar de foto's genomen zijn (niet bewaard)
        startSplats(scene, renderer, sp.list, { onFail: m => toast(m, 7000), onTop: [rider, ghost, ...bots.map(b => b.mesh)], onLoad: st => toast('Fotoscan geladen: ' + fmt(st.splats / 1e6, 2) + ' miljoen splats', 4000) });
        $('credit').textContent += ' · Fotoscan: ' + sp.credit;
      }
    } else if (id >= CLIMB_ID) {
      const def = routeDef(id); if (!def) throw new Error('route bestaat niet meer');
      showLoad('Klim opbouwen…'); await tick();
      route = climbRoute(def); buildProcWorld(route); $('credit').textContent = def.climb ? 'Profiel: benadering van ' + def.n : '';
    } else {
      showLoad('Parcours opbouwen…'); await tick();
      route = procRoute(id); buildProcWorld(route); buildStadium(W.world, route, false); $('credit').textContent = '';
    }
  } catch (e) {
    log('Wereld laden mislukt: ' + e.message); toast('Wereld laden mislukt: ' + e.message, 8000);
    if (id !== 0) return setWorld(0);
  }
  showLoad('');
  dist = rideStart = free ? 8 : (route.start || 0); speed = 0; camYaw = null; lastY = null; climb = 0; elapsed = 0; energy = 0;
  bots.forEach((b, i) => { b.dist = dist + 25 + i * 30; b.speed = 0; });
  $('street').classList.toggle('show', !!route.names);
  rememberFog();
  resetGame(route, 'w' + id + ':' + Math.round(route.len)); ghost.visible = false;
  drawProfileBase(); drawMiniBase();
}

/* ---------- fysica ---------- */
function step(P, sp, d, m, cda, dt) {
  const g = gradeAt(route, d), G = 9.81, crr = route.cob && route.cob[idxAt(route, d)] ? .013 : .0045, rho = 1.2, th = Math.atan(g), v = Math.max(sp, .6);
  const F = P / v - .5 * rho * cda * sp * sp - m * G * (crr * Math.cos(th) + Math.sin(th));
  sp = Math.max(0, sp + F / (m + 1.5) * dt); if (P < 1 && sp < .3) sp = 0; return sp;
}
let drafting = false;
function physics(dt) {
  const P = live.power;
  if (race.state === 'count') { speed = 0; return; }
  const others = race.state ? race.bots : botsOn ? bots : [];
  drafting = !free && others.some(b => { const gap = b.dist - dist; return gap > .8 && gap < 7; });
  speed = step(P, speed, dist, cfg.weight + cfg.bike, drafting ? .22 : .32, dt);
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
  updateWorkoutHUD(p3);
  { const f = p3 / cfg.ftp, lim = [.55, .75, .9, 1.05, 1.2]; let z = 0; while (z < 5 && f >= lim[z]) z++; const zc = zoneColor([.4, .65, .82, .97, 1.12, 1.4][z]);
    const pw = $('pw'); pw.style.setProperty('--zc', zc); $('zl').textContent = 'Z' + (z + 1); [...$('zbar').children].forEach((el, i) => el.classList.toggle('on', i === z)); }
  $('vAvg').textContent = 'gem. ' + (elapsed > 1 ? Math.round(energy / elapsed) : 0) + ' W';
  $('vC').textContent = Math.round(live.cadence);
  $('vH').textContent = live.hr && now - live.hrAt < 6000 ? live.hr : '--';
  $('vS').textContent = fmt(speed * 3.6, 1);
  const s = Math.floor(elapsed), hh = Math.floor(s / 3600), mm = Math.floor(s / 60) % 60, ss = s % 60;
  $('vT').textContent = (hh ? hh + ':' + String(mm).padStart(2, '0') : mm) + ':' + String(ss).padStart(2, '0');
  $('vD').textContent = fmt(Math.max(0, dist - rideStart) / 1000, 2);
  $('vUp').textContent = Math.round(climb);
  $('draft').classList.toggle('show', riding && drafting);
  if (free) showTurns();
  const g = gradeAt(route, dist) * 100;
  $('vG').textContent = (g > 0 ? '+' : '') + fmt(g, 1); $('grade').style.background = pColor(g);
  if (route.names) $('street').textContent = route.names[idxAt(route, dist)] || route.name;
}

/* ---------- afslagen kiezen ---------- */
const ARROW = a => `<svg viewBox="0 0 24 24" width="30" height="30" style="transform:rotate(${(a * 180 / Math.PI).toFixed(0)}deg)"><path d="M12 20V5M5 11l7-7 7 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let turnKey = '';
function showTurns() {
  const nx = free.next(dist), el = $('turns');
  if (!nx || nx.at > 140 || nx.opts.length < 2 && Math.abs(nx.opts[0].ang) < .5) { el.classList.remove('show'); document.body.classList.remove('turning'); turnKey = ''; return; }
  const chosen = nx.chosen, key = nx.k + ':' + nx.opts.map(o => o.e.i + (o.e === chosen.e && o.dir === chosen.dir ? '*' : '')).join(',');
  $('tDist').textContent = 'Kruispunt over ' + Math.max(0, Math.round(nx.at / 10) * 10) + ' m';
  if (key !== turnKey) {
    turnKey = key;
    $('tOpts').innerHTML = nx.opts.map((o, i) => `<button class="turn${o.e === chosen.e && o.dir === chosen.dir ? ' on' : ''}" data-i="${i}">${ARROW(o.ang)}<span>${esc(o.name || (Math.abs(o.ang) > 2.6 ? 'Keren' : 'Naamloze weg'))}</span></button>`).join('');
    $('tOpts').querySelectorAll('.turn').forEach(b => b.onclick = () => { const o = nx.opts[+b.dataset.i]; free.choose(nx.k, o); turnKey = ''; showTurns(); });
  }
  el.classList.add('show'); document.body.classList.add('turning');
}
addEventListener('keydown', e => {
  if (!free || !$('turns').classList.contains('show')) return;
  const nx = free.next(dist); if (!nx) return;
  const pick = e.key === 'ArrowLeft' ? nx.opts[0] : e.key === 'ArrowRight' ? nx.opts[nx.opts.length - 1] : e.key === 'ArrowUp' ? nx.opts.reduce((m, o) => Math.abs(o.ang) < Math.abs(m.ang) ? o : m) : null;
  if (pick) { free.choose(nx.k, pick); turnKey = ''; showTurns(); }
});

/* ---------- hoogteprofiel en minikaart ---------- */
const prof = $('prof'), mini = $('mini'); let profB = null, miniB = null;
function prepCanvas(c) { const w = c.clientWidth, h = c.clientHeight, dpr = Math.min(devicePixelRatio, 2); c.width = w * dpr; c.height = h * dpr; const x = c.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); return { x, w, h, dpr }; }
function drawProfileBase() {
  if (!route || !prof.clientWidth) return;
  const { w, h, dpr } = prepCanvas(prof);
  const lo = aMin(route.h), hi = aMax(route.h) + .001, top = 30, bot = h - 10;
  const Y = y => bot - (y - lo) / (hi - lo) * (bot - top) * (hi - lo < 25 ? (hi - lo) / 25 : 1);
  const N = 500, pts = []; for (let i = 0; i <= N; i++) { const d = i / N * route.len; pts.push([i / N * w, Y(at(route, d).y), gradeAt(route, d) * 100]); }
  profB = { w, h, dpr, Y, pts, lo, hi };
}
const pColor = g => g < -2 ? '#46a8ff' : g < 2 ? '#ffe14a' : g < 4.5 ? '#ffb21a' : g < 7.5 ? '#ff7a1a' : '#ef3b4f';
function pin(x, px, py, col, me, label) {
  x.save(); x.translate(Math.max(15, Math.min(x.canvas.clientWidth - 15, px)), py);
  x.strokeStyle = me ? '#fff' : 'rgba(255,255,255,.7)'; x.lineWidth = 2; x.beginPath(); x.moveTo(0, 0); x.lineTo(0, -12); x.stroke();
  const r = me ? 13 : 10; x.fillStyle = col; x.beginPath(); x.arc(0, -12 - r, r, Math.PI * .25, Math.PI * .75, true); x.lineTo(0, -10); x.closePath(); x.fill();
  x.strokeStyle = 'rgba(0,0,0,.35)'; x.lineWidth = 1; x.stroke();
  // helmpje
  x.fillStyle = '#fff'; x.beginPath(); x.arc(0, -12 - r + 2, r * .55, Math.PI, 0); x.fill(); x.fillStyle = col; x.fillRect(-r * .55, -12 - r + 1, r * 1.1, 2);
  if (label) { x.fillStyle = '#111'; x.font = '700 10px Inter,sans-serif'; x.textAlign = 'center'; x.fillText(label, 0, -12 - r + 9); }
  x.restore();
}
function drawProfile() {
  if (!profB) return; const { w, h, dpr, pts } = profB; const x = prof.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, h);
  const L = route.len, d = ((dist % L) + L) % L, px = d / L * w, bot = h - 4;
  // schaduwvlak onder het profiel
  x.fillStyle = 'rgba(0,0,0,.28)'; x.beginPath(); x.moveTo(0, bot); pts.forEach(p => x.lineTo(p[0], p[1])); x.lineTo(w, bot); x.closePath(); x.fill();
  // lijn in hellingskleuren, gereden stuk gedempt
  x.lineWidth = 6; x.lineCap = 'round';
  for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i]; x.globalAlpha = b[0] <= px && !free ? .55 : 1; x.strokeStyle = pColor(b[2]); x.beginPath(); x.moveTo(a[0], a[1]); x.lineTo(b[0], b[1]); x.stroke(); }
  x.globalAlpha = 1;
  // segmenten als dunne lijn onder het profiel
  if (!free && game.segs.length) for (const sg of game.segs) { const a0 = (((route.start || 0) + sg.a) % L) / L * w, a1 = a0 + (sg.b - sg.a) / L * w; x.fillStyle = sg.kind === 'klim' ? '#ef3b4f' : '#3cc85a'; x.fillRect(a0, bot - 1, Math.max(2, Math.min(a1, w) - a0), 3); }
  const yAt = xx => { const k = Math.max(0, Math.min(pts.length - 1, Math.round(xx / w * (pts.length - 1)))); return pts[k][1]; };
  const others = [];
  if (!free) { if (race.state) race.bots.forEach(b => others.push([b.dist, '#' + b.mesh.userData.kitCol, b.name[0]])); else if (botsOn) bots.forEach(b => others.push([b.dist, '#' + new THREE.Color(b.c).getHexString(), b.name[0]])); }
  if (ghost.visible) others.push([ghost.userData.d, 'rgba(230,240,255,.85)', '']);
  for (const [od, col, lab] of others) { if (od == null) continue; const ox = ((od % L) + L) % L / L * w; pin(x, ox, yAt(ox), col, false, lab); }
  pin(x, px, yAt(px), '#2aa7e8', true, '');
  // tekstregel
  $('pName').textContent = free ? 'Vrij rijden' : route.name;
  $('pDone').textContent = fmt(Math.max(0, dist - rideStart) / 1000, 2) + ' km';
  $('pLeft').textContent = fmt((L - d) / 1000, 2) + ' km';
  $('pUp').textContent = Math.round(climb) + ' m' + (free ? '' : ' / ' + Math.round(route.climb) + ' m');
  drawAhead();
}
// hellingsbadge: het komende stuk als oranje trapje
function drawAhead() {
  const c = $('gAhead'); if (!c.clientWidth) return; const W = c.clientWidth, H = c.clientHeight, dpr = Math.min(devicePixelRatio, 2);
  if (c.width !== W * dpr) { c.width = W * dpr; c.height = H * dpr; }
  const x = c.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, H);
  const n = 26, span = 520, hs = []; for (let i = 0; i <= n; i++) hs.push(at(route, dist + i / n * span).y);
  const lo = aMin(hs), rng = Math.max(6, aMax(hs) - lo), bw = W / n;
  for (let i = 0; i < n; i++) {
    const g = (hs[i + 1] - hs[i]) / (span / n) * 100, hh = 6 + (hs[i + 1] - lo) / rng * (H - 8);
    x.fillStyle = pColor(g); x.fillRect(i * bw + .5, H - hh, bw - 1.5, hh);
    x.fillStyle = 'rgba(0,0,0,.25)'; for (let yy = H - hh + 3; yy < H; yy += 4) x.fillRect(i * bw + .5, yy, bw - 1.5, 1);
  }
}
function drawMiniBase() {
  if (!route || !mini.clientWidth) return;
  const { w, h, dpr } = prepCanvas(mini);
  let a = 1e9, b = -1e9, c = 1e9, e = -1e9; for (const p of route.pts) { a = Math.min(a, p[0]); b = Math.max(b, p[0]); c = Math.min(c, p[1]); e = Math.max(e, p[1]); }
  const sc = Math.min((w - 20) / (b - a), (h - 20) / (e - c)), ox = (w - (b - a) * sc) / 2, oz = (h - (e - c) * sc) / 2;
  miniB = { w, h, dpr, M: (px, pz) => [ox + (px - a) * sc, oz + (pz - c) * sc] };
}
function drawMini() {
  if (!miniB) return; const { w, h, dpr } = miniB; let { M } = miniB; const x = mini.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, h);
  if (free) {
    const p = at(route, dist), sc = w / 700; M = (px, pz) => [w / 2 + (px - p.x) * sc, h / 2 + (pz - p.z) * sc];
    x.strokeStyle = 'rgba(255,255,255,.28)'; x.lineWidth = 2; x.beginPath();
    route.net.city.edges.forEach((e, i) => { const pts = free.E[i].pts; if (Math.abs(pts[0][0] - p.x) > 900 || Math.abs(pts[0][1] - p.z) > 900) return; pts.forEach((q, k) => { const [u, v] = M(q[0], q[1]); k ? x.lineTo(u, v) : x.moveTo(u, v); }); }); x.stroke();
    x.strokeStyle = '#ff6a13'; x.lineWidth = 4; x.lineJoin = 'round'; x.beginPath(); const i0 = idxAt(route, dist); for (let i = i0; i < route.N; i++) { const [u, v] = M(route.pts[i][0], route.pts[i][1]); i > i0 ? x.lineTo(u, v) : x.moveTo(u, v); } x.stroke();
    x.fillStyle = '#fff'; x.strokeStyle = '#0b1620'; x.lineWidth = 3; x.beginPath(); x.arc(w / 2, h / 2, 6, 0, 7); x.fill(); x.stroke(); return;
  }
  if (route.city && !route.google) { x.strokeStyle = 'rgba(255,255,255,.13)'; x.lineWidth = 1; x.beginPath(); for (const rd of route.city.roads) rd.p.forEach((p, i) => { const [u, v] = M(p[0], p[1]); i ? x.lineTo(u, v) : x.moveTo(u, v); }); x.stroke(); }
  x.lineJoin = 'round'; x.strokeStyle = 'rgba(255,255,255,.35)'; x.lineWidth = 4; x.beginPath(); route.pts.forEach((p, i) => { const [u, v] = M(p[0], p[1]); i ? x.lineTo(u, v) : x.moveTo(u, v); }); x.closePath(); x.stroke();
  const n = idxAt(route, dist); x.strokeStyle = '#ff6a13'; x.lineWidth = 4; x.beginPath(); for (let i = 0; i <= n; i += 2) { const [u, v] = M(route.pts[i][0], route.pts[i][1]); i ? x.lineTo(u, v) : x.moveTo(u, v); } x.stroke();
  const p = at(route, dist), [u, v] = M(p.x, p.z); x.fillStyle = '#fff'; x.strokeStyle = '#0b1620'; x.lineWidth = 3; x.beginPath(); x.arc(u, v, 6, 0, 7); x.fill(); x.stroke();
}

function showGap(lap) {
  const el = $('gap'), g = !free && riding ? ghostGap(lap, elapsed) : null;
  if (g == null || !ghost.visible) { el.classList.remove('show'); return; }
  el.classList.add('show'); el.classList.toggle('ahead', g < 0);
  el.textContent = 'Spook ' + (g < 0 ? '−' : '+') + fmt(Math.abs(g), 1) + ' s';
}

/* ---------- wedstrijd tegen de meerijders ---------- */
const RACERS = [['Jef', 0xffd400, 0x0a3d91], ['Mieke', 0xd7263d, 0xffffff], ['Rik', 0x1d9e5a, 0xffffff], ['Lotte', 0x7b3fe4, 0xffd400], ['Wout', 0x111111, 0xff6a13], ['Stijn', 0x2a8bd8, 0x111111]];
const race = { state: null, bots: [], len: 0, start: 0, t0: 0, done: [], myPlace: 0 };
function raceBots() {
  if (race.bots.length) return race.bots;
  race.bots = RACERS.map(([n, c, c2]) => { const m = buildRider(c, c2); m.userData.kitCol = new THREE.Color(c).getHexString(); const tag = nameTag(n); tag.scale.set(1.6, .4, 1); m.add(tag); m.userData.tag = tag; m.visible = false; scene.add(m); return { name: n, mesh: m, dist: 0, speed: 0, ped: Math.random() * 6, ph: Math.random() * 100, k: 1 }; });
  return race.bots;
}
function startRace(km, lvl) {
  if (free) return toast('Een wedstrijd kan op de vaste parcours, niet bij vrij rijden.', 4000);
  raceBots(); const base = cfg.ftp * ({ makkelijk: .78, gelijk: .92, zwaar: 1.05 }[lvl] || .92);
  const ks = [.86, .93, .97, 1.0, 1.04, 1.1].sort(() => Math.random() - .5);
  race.bots.forEach((b, i) => { b.k = ks[i]; b.P = base * b.k; b.dist = dist + 3.5 + Math.floor(i / 3) * 2.6; b.lane = (i % 3) - 1; b.speed = 0; b.fin = null; b.mesh.visible = true; });
  Object.assign(race, { state: 'count', len: km * 1000, start: dist, t0: elapsed, done: [], myPlace: 0, myFin: null });
  speed = 0; $('dlg').close(); $('race').classList.add('show'); if (!riding) setRiding(true);
}
function stopRace() { race.state = null; race.bots.forEach(b => b.mesh.visible = false); $('race').classList.remove('show'); $('cd').classList.remove('show'); }
function tickRace(dt, t) {
  if (!race.state) return;
  if (race.state === 'count') {
    const c = 3 - (elapsed - race.t0); const el = $('cd');
    if (c > 0) { if (el.textContent !== String(Math.ceil(c))) say(String(Math.ceil(c)), 2); el.textContent = Math.ceil(c); el.classList.add('show'); }
    else { race.state = 'go'; race.goT = elapsed; el.textContent = 'GO!'; say('Go!', 2); setTimeout(() => el.classList.remove('show'), 900); }
    return;
  }
  const raceT = elapsed - race.goT;
  for (const b of race.bots) {
    if (!riding) break;
    const left = race.start + race.len - b.dist, g = gradeAt(route, b.dist);
    let P = b.P * (1 + Math.sin((t + b.ph) * .15) * .07) * (g > .02 ? 1.12 : g < -.02 ? .8 : 1);
    if (left < 600 && left > 0) P *= 1.25 + b.k * .1; if (b.fin != null) P *= .55;
    const ahead = [...race.bots, { dist }].some(o => o !== b && o.dist - b.dist > .8 && o.dist - b.dist < 7);
    b.speed = step(P, b.speed, b.dist, 78, ahead ? .23 : .32, dt); b.dist += b.speed * dt;
    if (b.fin == null && b.dist >= race.start + race.len) { b.fin = raceT; race.done.push(b.name); }
  }
  if (race.myFin == null && dist >= race.start + race.len) {
    race.myFin = raceT; race.myPlace = race.done.length + 1; race.done.push('Jij');
    const pl = race.myPlace; if (pl === 1 && rec.cur) rec.cur.flags.raceWin = true;
    say(pl === 1 ? 'Gewonnen! Proficiat!' : 'Aangekomen als ' + pl + 'de.', 2);
    toast(pl === 1 ? 'Gewonnen! Je wint de wedstrijd in ' + hmsS(raceT) + '.' : 'Aangekomen als ' + pl + 'e in ' + hmsS(raceT) + '.', 7000);
    const id = race.t0; setTimeout(() => { if (race.t0 === id) stopRace(); }, 15000);
  }
}
const hmsS = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
function raceHUD() {
  if (!race.state || race.state === 'count') return;
  const all = [{ name: 'Jij', dist: Math.min(dist, race.start + race.len + 50), me: true, fin: race.myFin }, ...race.bots.map(b => ({ name: b.name, dist: b.dist, fin: b.fin }))];
  all.sort((a, b) => (a.fin != null || b.fin != null) ? ((a.fin ?? 1e9) - (b.fin ?? 1e9)) : b.dist - a.dist);
  const me = all.findIndex(x => x.me), v = Math.max(speed, 4), left = race.start + race.len - dist;
  $('raceTop').textContent = race.myFin != null ? 'Aangekomen · ' + (me + 1) + 'e van ' + all.length : 'Wedstrijd · nog ' + (left < 1000 ? Math.max(0, Math.round(left)) + ' m' : fmt(left / 1000, 1) + ' km') + ' · ' + (me + 1) + 'e';
  $('raceList').innerHTML = all.map((x, i) => {
    const gap = x.fin != null ? hmsS(x.fin) : x.me ? '' : ((x.dist - dist) / v > 0 ? '+' : '−') + Math.abs((x.dist - dist) / v).toFixed(1).replace('.', ',') + ' s';
    return `<li class="${x.me ? 'me' : ''}"><b>${i + 1}</b><span>${x.name}</span><em>${gap}</em></li>`;
  }).join('');
}
$('cRace').onclick = () => startRace(+$('iRaceKm').value, $('iRaceLvl').value);

/* ---------- stemcoach ---------- */
let vKm = 0, vRace = 9, vGoal = -99;
function voiceTick(t) {
  const km = Math.floor((dist - rideStart) / 1000);
  if (km < vKm) vKm = km;
  if (km > vKm) { vKm = km; if (!race.state) say('Kilometer ' + km + '. Gemiddeld ' + (elapsed > 1 ? Math.round(energy / elapsed) : 0) + ' watt.', 0); }
  if (race.state === 'go' && race.myFin == null) {
    const left = race.start + race.len - dist, mk = [1000, 500, 200].findIndex(m => left < m);
    const lvl = mk < 0 ? 9 : mk; if (lvl !== vRace && mk >= 0) { vRace = lvl; const pos = $('raceTop').textContent.match(/(\d+)e$/); say('Nog ' + kmTxt([1000, 500, 200][mk]) + (pos ? '. Je rijdt ' + pos[1] + 'de.' : '.'), 1); }
  } else vRace = 9;
  if (hasStadium() && match.last === 'home' && match.goalAt !== vGoal && t - match.goalAt < 1.5 && stadiumDist(rider.position) < 800) { vGoal = match.goalAt; say('Goal voor STVV!', 2); }
}

/* ---------- startscherm ---------- */
const homeOpen = () => $('home').classList.contains('show');
let homeMode = store.get('homeMode', 'vrij');
const WBG = w => w.google ? 'linear-gradient(135deg,#0f5960,#1f8a7a 60%,#7cc4a0)' : w.free ? 'linear-gradient(135deg,#123a6b,#2a6fc0 60%,#62b0e8)' : /Haspengouw/.test(w.name) ? 'linear-gradient(135deg,#2f5d22,#5f9a3a 55%,#f3c6d6)' : /Tongeren/.test(w.name) ? 'linear-gradient(135deg,#5a4320,#a8823e 60%,#e8cf8a)' : w.file ? 'linear-gradient(135deg,#5a2618,#b4644a 55%,#ffd400)' : 'linear-gradient(135deg,#2c2450,#5c4aa0 60%,#a89be0)';
function renderHome() {
  $('hWorlds').innerHTML = places().map(pl => { const sel = pl.o.find(o => o[0] === cfg.route), w0 = WORLDS.find(w => w.id === ((sel || pl.o[0]) || [])[0]) || {};
    return placeCard(pl, 'hw', pl.bg || WBG(w0)); }).join('');
  $('hWorlds').querySelectorAll('.seg button').forEach(b => b.onclick = () => { if (b.dataset.act) return builderAct(b.dataset.act, renderHome); const id = +b.dataset.id; if (id !== cfg.route) setWorld(id).then(renderHome); else renderHome(); });
  const wd = WORLDS.find(w => w.id === cfg.route) || {};
  $('hStartL').style.display = wd.free ? '' : 'none';
  document.querySelectorAll('.seg3 button').forEach(b => b.classList.toggle('on', b.dataset.m === homeMode));
  $('hoTraining').classList.toggle('show', homeMode === 'training'); $('hoRace').classList.toggle('show', homeMode === 'race');
  const wx = { zon: 'zonnig', bewolkt: 'bewolkt', regen: 'regen', buiten: 'echt weer' }[$('hWx').value], tm = $('hTime').value;
  const what = homeMode === 'training' ? ($('hWo').selectedOptions[0] || {}).textContent : homeMode === 'race' ? 'wedstrijd van ' + $('hRaceKm').value + ' km' : wd.free ? 'vrij rondrijden' : 'vrij fietsen';
  $('hSum').textContent = (wd.name || (route && route.name) || '') + ' · ' + what + ' · ' + (tm === 'klok' ? 'echte tijd' : tm) + ', ' + wx;
}
function syncHome() {
  for (const [a, b] of [['sBike', 'hBike'], ['sHr', 'hHr']]) { const src = $(a), dst = $(b); dst.className = 'hSt ' + (src.classList.contains('on') ? 'on' : src.classList.contains('wait') ? 'wait' : ''); dst.querySelector('span').textContent = src.querySelector('span').textContent; }
  $('hLvl').innerHTML = $('sLvl').innerHTML;
}
let fx = null;
async function refreshFixture() {
  fx = await fixtures(); const ft = fixtureText(fx); $('mdTxt').textContent = ft.t; document.querySelector('.mday').classList.toggle('live', ft.live);
}
async function goStayen() {
  const want = cfg.route === 4 ? 4 : 3;
  $('home').classList.remove('show'); document.body.classList.remove('home');
  if (cfg.route !== want || free) await setWorld(want);
  // dichtste punt van het parcours bij het stadion, 350 m ervoor starten
  let best = 1e9, bi = 0; route.pts.forEach((p, i) => { const d = stadiumDist({ x: p[0], z: p[1] }); if (d < best) { best = d; bi = i; } });
  dist = rideStart = route.s[bi] - 350; speed = 0; camYaw = null; lastY = null;
  bots.forEach((b, i) => { b.dist = dist + 25 + i * 30; b.speed = 0; });
  resetGame(route, 'w' + cfg.route + ':' + Math.round(route.len));
  const live = fx && liveMatch(fx);
  if (live) { match.real = live.kick; match.awayName = live.away.replace(/^(K|R|KRC|KV|KAA|RSC|RAFC|KVC|SV|OH|KAS)\s+/, ''); match.home = 0; match.away = 0; }
  else { match.awayName = ''; setMatchMinute(elapsedT(), 8); }
  if (wo.cur) stopWorkout(false);
  audio.unlock(); say(live ? 'Welkom op Stayen. De match is bezig!' : 'Welkom op Stayen. Allez Kanaries!', 2);
  setRiding(true); resize();
}
const elapsedT = () => (performance.now() - t0) / 1000;
$('mdGo').onclick = goStayen;
function openHome() {
  refreshFixture();
  setRiding(false); $('dlg').close(); stopRace();
  $('hWo').innerHTML = allWorkouts().map(w => `<option value="${w.id}">${w.name} (${Math.round(w.blocks.reduce((a, b) => a + b.d, 0) / 60)} min)</option>`).join('');
  $('hWo').value = store.get('homeWo', 'rustig'); $('hTime').value = amb.time; $('hWx').value = amb.wx; $('hStart').value = store.get('start', 0);
  document.body.classList.add('home'); $('home').classList.add('show'); renderHome(); syncHome();
}
setInterval(() => { if (homeOpen()) syncHome(); }, 500);
document.querySelectorAll('.seg3 button').forEach(b => b.onclick = () => { homeMode = b.dataset.m; store.set('homeMode', homeMode); renderHome(); });
for (const id of ['hWo', 'hRaceKm', 'hRaceLvl']) $(id).onchange = () => { if (id === 'hWo') store.set('homeWo', $('hWo').value); renderHome(); };
$('hTime').onchange = e => { setAmbience(e.target.value, null); $('iTime').value = e.target.value; renderHome(); };
$('hWx').onchange = e => { setAmbience(null, e.target.value); $('iWx').value = e.target.value; renderHome(); };
$('hStart').onchange = e => { store.set('start', +e.target.value); $('iStart').value = e.target.value; if (free) setWorld(cfg.route); };
$('hcBike').onclick = () => connectBike(false);
$('hcHr').onclick = connectHR;
$('hcDemo').onclick = () => $('cDemo').onclick();
$('hMenu').onclick = () => $('dlg').showModal();
$('cHome').onclick = () => openHome();
for (const [k, id, lab] of [['sfeer', 'fSfeer', 'sndSfeer'], ['lied', 'fLied', 'sndLied'], ['goal', 'fGoal', 'sndGoal']]) {
  $(id).onchange = async e => { const f = e.target.files[0]; if (!f) return; try { const d = await audio.setCustom(k, f); $(lab).textContent = f.name + ' · ' + d; store.set('snd_' + k, $(lab).textContent); audio.preview(k); toast('Geluid geladen. Je hoort het voortaan aan Stayen.', 4000); } catch (er) { toast('Dit geluidsbestand kan niet gelezen worden. Probeer mp3, m4a of wav.', 6000); } e.target.value = ''; };
  document.querySelector(`[data-del="${k}"]`).onclick = async () => { await audio.setCustom(k, null); $(lab).textContent = 'geen'; store.set('snd_' + k, 'geen'); };
  $(lab).textContent = store.get('snd_' + k, 'geen');
}
$('hGo').onclick = () => {
  if (!live.demo && !$('sBike').classList.contains('on')) toast('Er is nog geen fiets verbonden. Verbind je fiets via het menu of kies de demomodus.', 6000);
  $('home').classList.remove('show'); document.body.classList.remove('home');
  if (wo.cur) stopWorkout(false);
  if (homeMode === 'training') startWorkout($('hWo').value);
  if (homeMode === 'race') startRace(+$('hRaceKm').value, $('hRaceLvl').value);
  if (!riding) setRiding(true);
  resize();
};

/* ---------- camera ---------- */
const CAMS = { achter: { n: 'Achter de renner', v: [5.2, 2.4, 14, 1.1] }, dicht: { n: 'Dichtbij', v: [3, 1.5, 10, 1.1] }, eerste: { n: 'Eerste persoon', v: [0, 0, 0, 0] }, drone: { n: 'Drone', v: [16, 11, 6, 0] }, tv: { n: 'Tv-beeld', v: [0, 0, 0, 0] } };
let scanLane = 0; // zijwaartse verschuiving van de eerstepersoonscamera in een fotoscan (m naar rechts)
let camMode = CAMS[store.get('cam', 'achter')] ? store.get('cam', 'achter') : 'achter', camNameT = 0;
function nextCam() {
  const k = Object.keys(CAMS); camMode = k[(k.indexOf(camMode) + 1) % k.length]; store.set('cam', camMode);
  const el = $('camName'); el.textContent = CAMS[camMode].n; el.classList.add('show'); clearTimeout(camNameT); camNameT = setTimeout(() => el.classList.remove('show'), 1200);
}
$('bCam').onclick = nextCam;
addEventListener('keydown', e => { if ((e.key === 'c' || e.key === 'C') && !e.target.closest('input,select,textarea')) nextCam(); });

/* ---------- hoofdlus ---------- */
function resize() { renderer.setSize(innerWidth, innerHeight, false); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); drawProfileBase(); drawMiniBase(); }
addEventListener('resize', resize);
let last = performance.now(), uiT = 0, spT = 0, cullT = 0; const t0 = last;
const Q = new THREE.Quaternion(), E = new THREE.Euler();
function frame(now) {
  requestAnimationFrame(frame);
  if (!route) return;
  const dt = Math.min(.1, (now - last) / 1000); last = now; const t = (now - t0) / 1000;
  if (live.demo) demoTick(dt, t);
  if (!live.hasPower && live.cadAt) live.power = estPower(live.cadence);
  if (!live.demo && now - live.cadAt > 4000) { live.cadence = 0; if (!live.hasPower) live.power = 0; }
  if (!live.demo && live.hasPower && now - live.powerAt > 4000) live.power = 0;
  if (riding) { physics(dt); elapsed += dt; tickWorkout(dt); }
  if (riding) {
    if (!rec.cur) startRide((WORLDS.find(w => w.id === cfg.route) || {}).name || route.name, !!route.city);
    const a0 = at(route, dist), ll = route.city ? toLatLon(a0.x, a0.z, route.city.o) : [null, null];
    sample(now, { p: live.power, c: live.cadence, hr: live.hr && now - live.hrAt < 6000 ? live.hr : 0, v: speed, dist: dist - rideStart, alt: a0.y, lat: ll[0], lon: ll[1], climb });
  }
  if (free) { const sh = free.update(dist); if (sh || free.route !== route) { dist -= sh; rideStart -= sh; const g = route.google, n = route.net; route = free.route; route.google = g; route.net = n; drawProfileBase(); } }
  // meerijders
  if (riding) tickRace(dt, t);
  for (const b of race.state ? race.bots : []) {
    const ba = at(route, b.dist), bb = at(route, b.dist + 4), byaw = Math.atan2(bb.x - ba.x, bb.z - ba.z), off = b.lane * 1.1;
    b.mesh.position.set(ba.x + Math.cos(byaw) * off, ba.y + (route.google ? (gOff ?? 0) : 0) + .18, ba.z - Math.sin(byaw) * off);
    E.set(-Math.atan(gradeAt(route, b.dist)), byaw, leanRider(b.mesh, byaw, b.speed, dt), 'YXZ'); b.mesh.quaternion.setFromEuler(E);
    b.mesh.userData.tag.visible = b.mesh.position.distanceTo(cam.position) > 9;
    b.ped += (riding && race.state === 'go' ? 1.5 : 0) * 6.283 * dt; animRider(b.mesh, b.ped, b.speed / .35 * dt);
  }
  for (const b of bots) {
    b.mesh.visible = botsOn && !free && !race.state;
    if (!b.mesh.visible) continue;
    if (riding) { const P = b.wkg * 72 * (1 + Math.sin((t + b.ph) * .2) * .06); b.speed = step(P, b.speed, b.dist, 82, .32, dt); b.dist += b.speed * dt; }
    if (b.dist - dist > route.len / 2) b.dist -= route.len; if (dist - b.dist > route.len / 2) b.dist += route.len;
    const ba = at(route, b.dist), bb = at(route, b.dist + 4), byaw = Math.atan2(bb.x - ba.x, bb.z - ba.z);
    b.mesh.position.set(ba.x + Math.cos(byaw) * .9, ba.y + (route.google ? (gOff ?? 0) : 0) + .18, ba.z - Math.sin(byaw) * .9);
    E.set(-Math.atan(gradeAt(route, b.dist)), byaw, leanRider(b.mesh, byaw, b.speed, dt), 'YXZ'); b.mesh.quaternion.setFromEuler(E);
    b.ped += (riding ? (82 + b.wkg * 3) / 60 : 0) * 6.283 * dt; animRider(b.mesh, b.ped, b.speed / .35 * dt);
  }

  // spookrenner
  const lapD = route.len ? (((dist - (route.start || 0)) % route.len) + route.len) % route.len : 0;
  const gl = free ? null : ghostLap(elapsed);
  ghost.visible = gl != null && store.get('ghostOn', true);
  if (ghost.visible) {
    let gd = (route.start || 0) + gl; while (gd - dist > route.len / 2) gd -= route.len; while (dist - gd > route.len / 2) gd += route.len;
    const ga = at(route, gd), gb = at(route, gd + 4), gyaw = Math.atan2(gb.x - ga.x, gb.z - ga.z);
    ghost.userData.d = gd;
    ghost.position.set(ga.x - Math.cos(gyaw) * .9, ga.y + (route.google ? (gOff ?? 0) : 0) + .18, ga.z + Math.sin(gyaw) * .9);
    E.set(-Math.atan(gradeAt(route, gd)), gyaw, 0, 'YXZ'); ghost.quaternion.setFromEuler(E);
    animRider(ghost, t * 9, riding ? .4 : 0);
  }
  // renner
  const a = at(route, dist), b = at(route, dist + 4), yaw = Math.atan2(b.x - a.x, b.z - a.z), g = gradeAt(route, dist);
  let y = a.y;
  if (route.google) {
    if (now - gOffT > 150) { gOffT = now; const gy = googleMod.googleGround(a.x, a.z); if (gy != null) { const tgt = gy - a.y; gOff = gOff == null ? tgt : gOff + (tgt - gOff) * .25; } }
    y = a.y + (gOff ?? 0);
    if (!gStartT) gStartT = now;
    if (now - gStartT > 25000 && !googleMod.google.failed && (gOff == null || !googleMod.googleVisible())) googleMod.google.onFail(new Error('na 25 s nog geen beeld'));
    if (gOff == null) showLoad('Google 3D laden…'); else if ($('loadT').textContent.startsWith('Google') && $('load').classList.contains('show')) showLoad('');
  }
  rider.position.set(a.x, y + .18, a.z);
  if (rider.userData.blob) rider.userData.blob.visible = !!route.google;
  E.set(-Math.atan(g), yaw, leanRider(rider, yaw, speed, dt), 'YXZ'); rider.quaternion.setFromEuler(E);
  pedal += (live.cadence / 60) * 6.283 * dt * (riding ? 1 : 0);
  animRider(rider, pedal, speed / .35 * dt);

  // camera achter de renner
  if (camYaw == null) camYaw = yaw;
  let dy = yaw - camYaw; while (dy > Math.PI) dy -= 6.283; while (dy < -Math.PI) dy += 6.283; camYaw += dy * Math.min(1, dt * 2.2);
  const V = CAMS[camMode].v, gy = y - a.y; rider.visible = camMode !== 'eerste';
  if (camMode === 'eerste') {
    // in een fotoscan: op de plek van de dashcam (rechterrijstrook, iets lager), dan is het beeld het scherpst
    const ahead = at(route, dist + 12), lx = -Math.cos(yaw) * scanLane, lz = Math.sin(yaw) * scanLane, eh = scanLane ? 1.4 : 1.55;
    cam.position.set(a.x + Math.sin(yaw) * .25 + lx, y + eh, a.z + Math.cos(yaw) * .25 + lz); cam.lookAt(ahead.x + lx, ahead.y + gy + eh - .2, ahead.z + lz);
  } else if (camMode === 'tv') {
    const ang = camYaw + Math.PI / 2 + Math.sin(t * .05) * .9, R = 7.5;
    cam.position.set(a.x + Math.sin(ang) * R, y + 1.8, a.z + Math.cos(ang) * R); cam.lookAt(a.x, y + 1, a.z);
  } else {
    // Google 3D: wat hoger en verder achter de renner; fotogrammetrie oogt van iets hoger veel minder gesmolten
    const gcam = route.google && camMode === 'achter', cd = gcam ? 10 : V[0] * (route.city || camMode !== 'achter' ? 1 : 1.25), ch = gcam ? 5 : V[1];
    const back = at(route, dist - cd);
    cam.position.set(a.x - Math.sin(camYaw) * cd, Math.max(back.y, a.y) + gy + ch, a.z - Math.cos(camYaw) * cd);
    if (route.cob && route.cob[idxAt(route, dist)] && speed > .5) { const k = Math.min(1, speed / 9) * .045; cam.position.x += (Math.random() - .5) * k; cam.position.y += (Math.random() - .5) * k * 1.6; } // kasseien trillen
    const la = route.google && camMode === 'achter' ? 24 : V[2];
    const ahead = at(route, dist + la); cam.lookAt(ahead.x, ahead.y + gy + V[3], ahead.z);
  }
  followSun(rider.position);
  if (!route.google) { updateOrtho(rider.position, now); updateMly(rider.position, now); }
  if (now - cullT > 500) { cullT = now; W.cullChunks(rider.position, cfg.quality === 'hoog' ? 1300 : 900); }
  // matchdag op Stayen
  if (hasStadium()) {
    const sd = stadiumDist(rider.position), near = Math.max(0, Math.min(1, (800 - sd) / 600));
    tickMatch(t, near > .2); audio.update(near, t);
    if (sd < 1500) updateStadium(t, dt, rider.position, match.excite, route.google ? googleMod.googleGround : null);
    const sc = $('score'); sc.classList.toggle('show', near > 0); if (near > 0 && now - uiT > 240) sc.textContent = scoreText();
  } else $('score').classList.remove('show');
  updateAmbience(t, cam, rider.position, yaw);
  if (route.google) googleMod.updateGoogle(cam, renderer);
  renderer.render(scene, cam);
  splatTick(now, f => { toast('Fotoscan-test: ' + Math.round(f) + ' beelden per seconde', 6000); log('Fotoscan: ' + f.toFixed(1) + ' fps'); });

  if (now - uiT > 250) {
    tickGame(route, lapD, elapsed, riding); showGap(lapD);
    if (riding) voiceTick(t);
    if (rec.cur && riding) {
      const F = rec.cur.flags; if (amb.now.t === 'nacht') F.night = true; if (amb.now.w === 'regen') F.rain = true;
      if (hasStadium()) { const sd = stadiumDist(rider.position); if (sd < 400 && match.min >= 1 && match.min <= 90) F.stayen = true; if (sd < 600 && match.last === 'home' && t - match.goalAt < 2) F.goal = true; }
    }
  }
  if (now - uiT > 250) { uiT = now; updateHUD(); raceHUD(); drawProfile(); drawMini(); sendGrade(g * 100); if (route.google) $('credit').textContent = googleMod.googleCredits(); }
  if (spConnected() && now - spT > 5000) { spT = now; spPoll(); }
}

/* ---------- rit afsluiten ---------- */
async function endRide(show) {
  const flags = rec.cur ? rec.cur.flags : {}; const r = await finishRide(); if (!r) return false;
  const res = await afterRide(r, flags);
  if (show) { $('dlg').close(); showSummary(r); }
  else toast('Vorige rit bewaard: +' + res.gain + ' XP' + (res.fresh.length ? ' en ' + res.fresh.length + ' nieuwe badge' + (res.fresh.length > 1 ? 's' : '') : '') + '.', 5000);
  return true;
}
ridesUI.open = id => { $('dlg').close(); showSummary(id); };
$('sumClose').onclick = () => { $('sumDlg').close(); if (homeAfterSum) { homeAfterSum = false; openHome(); } };
let homeAfterSum = false;
showLevel();

/* ---------- bediening ---------- */
function setRiding(on) { riding = on; const b = $('bPause'); b.textContent = on ? 'Pauze' : (elapsed > 0 ? 'Verder' : 'Start'); b.classList.toggle('paused', !on); if (on) wake(); syncPause(); }
// pauzemenu: verder, rit beëindigen (bewaren) of zonder bewaren naar het startscherm
function syncPause() { const show = !riding && elapsed > 3 && !document.body.classList.contains('home'); $('pauseMenu').classList.toggle('show', show); if (!show) { $('pmDiscard').classList.remove('sure'); $('pmDiscard').textContent = 'Naar startscherm zonder bewaren'; } }
function resetRide() { dist = rideStart = free ? dist : (route.start || 0); elapsed = 0; energy = 0; climb = 0; }
let wl = null; async function wake() { try { if (!wl && navigator.wakeLock) { wl = await navigator.wakeLock.request('screen'); wl.addEventListener('release', () => wl = null); } } catch (e) { } }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && riding) wake(); if (document.visibilityState === 'hidden') saveCur(); });
addEventListener('pagehide', () => saveCur());

$('bPause').onclick = () => setRiding(!riding);
$('pmGo').onclick = () => setRiding(true);
$('pmEnd').onclick = async () => {
  $('pauseMenu').classList.remove('show'); const ok = await endRide(true);
  resetRide(); renderRides(); setRiding(false);
  if (ok) homeAfterSum = true; else { toast('Rit was te kort om te bewaren (minder dan 30 seconden).', 3500); openHome(); }
};
$('pmDiscard').onclick = async () => {
  const b = $('pmDiscard'); if (!b.classList.contains('sure')) { b.classList.add('sure'); b.textContent = 'Zeker? Tik nog eens om de rit te wissen'; return; }
  await discardRide(); resetRide(); setRiding(false); openHome();
};
document.addEventListener('pointerdown', () => audio.unlock(), { once: false, passive: true });
$('bMenu').onclick = () => $('dlg').showModal();
$('cClose').onclick = () => $('dlg').close();
// HUD-blokken onder elkaar zetten op basis van de echte hoogte (scherm- en lettergrootte verschillen per toestel)
function layoutHud() {
  const pw = $('pw').getBoundingClientRect(), gb = $('gradeBox');
  gb.style.top = Math.round(pw.bottom + 10) + 'px';
  const g = gb.getBoundingClientRect(); $('wo').style.top = Math.round(g.bottom + 8) + 'px';
}
addEventListener('resize', layoutHud); setInterval(layoutHud, 1500); setTimeout(layoutHud, 300);
$('cEnd').onclick = async () => {
  setRiding(false); const ok = await endRide(true);
  if (!ok) toast('Rit was te kort om te bewaren (minder dan 30 seconden).', 4000);
  dist = rideStart = free ? dist : (route.start || 0); elapsed = 0; energy = 0; climb = 0; renderRides(); setRiding(false);
};
document.querySelectorAll('.tab').forEach(t => t.onclick = () => {
  if (t.dataset.t === 'tRit') { renderRides(); renderBadges(); }
  document.querySelectorAll('.tab').forEach(x => x.classList.toggle('on', x === t));
  document.querySelectorAll('.pane').forEach(p => p.classList.toggle('on', p.id === t.dataset.t));
});
bt.onConnected = () => { $('demo').classList.remove('show'); live.demo = false; if (homeOpen()) return; $('dlg').close(); if (!riding) setRiding(true); };
$('cBike').onclick = () => connectBike(false);
$('cBikeAll').onclick = () => connectBike(true);
$('cHr').onclick = connectHR;
$('cDemo').onclick = () => { live.demo = true; live.src = 'demo'; $('demo').classList.add('show'); setChip('sBike', 'on', 'Demomodus'); if (homeOpen()) return; $('dlg').close(); if (!riding) setRiding(true); };
$('dMinus').onclick = () => setDemoTarget(-20);
$('dPlus').onclick = () => setDemoTarget(20);

initBuilder();
function renderWorlds() {
  $('worlds').innerHTML = places().map(pl => placeCard(pl, 'place')).join('');
  $('worlds').querySelectorAll('.seg button').forEach(b => b.onclick = () => { if (b.dataset.act) { $('dlg').close(); return builderAct(b.dataset.act, renderWorlds); } $('dlg').close(); setRiding(false); setWorld(+b.dataset.id); });
}
$('iStart').value = store.get('start', 0); $('iStart').onchange = e => { store.set('start', +e.target.value); if (free) { $('dlg').close(); setRiding(false); setWorld(cfg.route); } };
$('iKey').value = cfg.gkey; $('iKey').onchange = e => { cfg.gkey = e.target.value.trim(); store.set('gkey', cfg.gkey); };
$('iW').value = cfg.weight; $('iW').onchange = e => { cfg.weight = Math.min(150, Math.max(35, +e.target.value || 76)); store.set('weight', cfg.weight); };
$('iLvl').value = cfg.lvl; $('iLvl').onchange = e => { cfg.lvl = Math.min(10, Math.max(1, +e.target.value || 5)); store.set('lvl', cfg.lvl); };
$('iSnd').checked = store.get('snd', true); audio.enabled = $('iSnd').checked; $('iSnd').onchange = e => { audio.enabled = e.target.checked; store.set('snd', e.target.checked); };
$('iFtp').value = cfg.ftp; $('iFtp').onchange = e => { const v = Math.round(+e.target.value); if (v >= 60 && v <= 500) { cfg.ftp = v; store.set('ftp', v); renderWorkouts(); } };
$('iErg').checked = cfg.erg; $('iErg').onchange = e => { cfg.erg = e.target.checked; store.set('erg', cfg.erg); };
$('iZwo').onchange = e => { importZwo([...e.target.files]); e.target.value = ''; };
renderWorkouts();
$('iFac').checked = cfg.facades; $('iFac').onchange = e => { cfg.facades = e.target.checked; store.set('facades', cfg.facades); if (!WORLDS.find(w => w.id === cfg.route)?.google) setWorld(cfg.route); };
$('iMobj').checked = cfg.mobj; $('iMobj').onchange = e => { cfg.mobj = e.target.checked; store.set('mobj', cfg.mobj); if (!WORLDS.find(w => w.id === cfg.route)?.google) setWorld(cfg.route); };
$('iMly').value = cfg.mly; $('iMly').onchange = e => { cfg.mly = e.target.value.trim(); store.set('mly', cfg.mly); if (cfg.facades && !WORLDS.find(w => w.id === cfg.route)?.google) setWorld(cfg.route); };
$('iPhoto').checked = cfg.photo; $('iPhoto').onchange = e => { cfg.photo = e.target.checked; store.set('photo', cfg.photo); if (!WORLDS.find(w => w.id === cfg.route)?.google) setWorld(cfg.route); };
$('iTime').value = amb.time; $('iTime').onchange = e => setAmbience(e.target.value, null);
$('iWx').value = amb.wx; $('iWx').onchange = e => setAmbience(null, e.target.value);
$('iVoice').checked = store.get('voice', true); $('iVoice').onchange = e => store.set('voice', e.target.checked);
whenVoices(() => { // stemkeuze: alle Nederlandse stemmen, natuurlijkste eerst
  const sel = $('iVoiceName'), want = store.get('voiceName', '');
  sel.innerHTML = '<option value="">Automatisch (natuurlijkste)</option>' + dutchVoices().map(v => `<option>${v.name.replace(/</g, '')}</option>`).join('');
  sel.value = dutchVoices().some(v => v.name === want) ? want : '';
});
$('iVoiceName').onchange = e => setVoice(e.target.value);
$('iVoiceRate').value = String(store.get('voiceRate', 1)); $('iVoiceRate').onchange = e => store.set('voiceRate', +e.target.value);
$('bVoiceTest').onclick = () => { const v = currentVoice(); say('Goed bezig! Nog twee kilometer tot de top. Hou je tempo vast.', 2, true); if (!v) toast('Geen Nederlandse stem gevonden op dit toestel. Installeer er een via de spraakinstellingen van Android.', 4000); };
$('iKit').value = store.get('kit', 'kanarie'); $('iKit').onchange = e => { store.set('kit', e.target.value); const n = buildRider(...KITS[e.target.value]); n.position.copy(rider.position); n.quaternion.copy(rider.quaternion); scene.remove(rider); rider = n; scene.add(rider); };
$('iGhost').checked = store.get('ghostOn', true); $('iGhost').onchange = e => store.set('ghostOn', e.target.checked);
$('iBots').checked = botsOn; $('iBots').onchange = e => { botsOn = e.target.checked; store.set('bots', botsOn); };
$('iSim').checked = cfg.sim; $('iSim').onchange = e => { cfg.sim = e.target.checked; store.set('sim', cfg.sim); };
$('iQ').value = cfg.quality; $('iQ').onchange = e => { store.set('quality', e.target.value); location.reload(); };
$('cFull').onclick = async () => { try { document.fullscreenElement ? await document.exitFullscreen() : await document.documentElement.requestFullscreen(); } catch (e) { toast('Volledig scherm is hier niet toegestaan.', 2500); } };

// Spotify
$('spRedir').textContent = location.origin + location.pathname;
$('iSp').value = cfg.spClient; $('iSp').onchange = e => { cfg.spClient = e.target.value.trim() || SP_CLIENT; store.set('spClient', cfg.spClient); };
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
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(e => log('Offline-modus niet actief: ' + e.message));
  if (qs.has('wo')) startWorkout(qs.get('wo'));
  if (qs.has('race')) startRace(+qs.get('race') || 5, 'gelijk');
  if (qs.has('tijd') || qs.has('weer')) setAmbience(qs.get('tijd'), qs.get('weer'));
  requestAnimationFrame(frame);
  if (spConnected()) spPoll();
  if (!qs.has('nodlg') && !qs.has('code')) openHome();
  log(navigator.bluetooth ? 'Web Bluetooth beschikbaar' : 'Web Bluetooth niet beschikbaar in deze browser');
})();
