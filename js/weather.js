// Tijd van de dag (dag, avond, nacht) en weer (zon, bewolkt, regen), ook volgens de klok en het echte weer
import * as THREE from 'three';
import { store, toast, log } from './state.js';
import { scene, renderer, sky, skyMat, hemi, sun, SUN_DIR, facadeMats, glowMat, lampHeadMat, roadMats } from './world.js';

export const amb = { time: store.get('ambTime', 'dag'), wx: store.get('ambWx', 'zon'), now: { t: 'dag', w: 'zon' }, real: null };

const TIMES = {
  dag: { top: 0x2f7fd0, mid: 0x8ec3ea, hor: 0xcfe3ee, sun: [.45, .55, .7], sc: 0xfff0dc, si: 2.6, hs: 0xdcecff, hg: 0x5d6b45, hi: 1.6, exp: 1.05, win: 0, lamp: false, stars: false, head: 0 },
  avond: { top: 0x2c4f96, mid: 0xd99a72, hor: 0xf5bd8a, sun: [.75, .13, .65], sc: 0xffa860, si: 2.1, hs: 0xffd0a8, hg: 0x4a3e30, hi: .95, exp: .95, win: .55, lamp: true, stars: false, head: .6 },
  nacht: { top: 0x02050d, mid: 0x08122a, hor: 0x16213a, sun: [-.35, .6, .45], sc: 0x9fb4ff, si: .28, hs: 0x5a78b8, hg: 0x0d1015, hi: .32, exp: .9, win: 1, lamp: true, stars: true, head: 1 },
};
const C = new THREE.Color(), C2 = new THREE.Color();

/* ---------- sterren ---------- */
const stars = (() => {
  const n = 1500, p = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const u = Math.random() * 6.283, v = Math.acos(1 - Math.random() * .95); p.set([Math.sin(v) * Math.cos(u) * 15000, Math.cos(v) * 15000, Math.sin(v) * Math.sin(u) * 15000], i * 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  const m = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: .85, depthWrite: false }));
  m.visible = false; m.renderOrder = -1; sky.add(m); return m;
})();

/* ---------- regen (in een shader, kost bijna niets) ---------- */
const BOX = new THREE.Vector3(70, 36, 70);
const rainMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, fog: false,
  uniforms: { t: { value: 0 }, cam: { value: new THREE.Vector3() }, box: { value: BOX }, col: { value: new THREE.Color(0xaebdcc) } },
  vertexShader: `attribute float e; uniform float t; uniform vec3 cam, box; varying float a;
    void main(){ vec3 b = position; b.y -= t * 13. / box.y; b.x += t * 1.6 / box.x;
      vec3 w = cam + (fract(b - cam / box) - .5) * box; w += vec3(.18, -1.1, 0.) * e;
      a = (1. - e * .7) * smoothstep(box.x * .5, 4., length(w.xz - cam.xz));
      gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.); }`,
  fragmentShader: `uniform vec3 col; varying float a; void main(){ gl_FragColor = vec4(col, a * .7); }`,
});
const rain = (() => {
  const n = 9000, p = new Float32Array(n * 6), e = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { const x = Math.random(), y = Math.random(), z = Math.random(); p.set([x, y, z, x, y, z], i * 6); e[i * 2 + 1] = 1; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('e', new THREE.BufferAttribute(e, 1));
  const m = new THREE.LineSegments(g, rainMat); m.frustumCulled = false; m.visible = false; m.renderOrder = 4; scene.add(m); return m;
})();

/* ---------- koplamp van de renner ---------- */
export const headLight = new THREE.PointLight(0xfff1d6, 0, 38, 1.2);
scene.add(headLight);

/* ---------- toepassen ---------- */
function resolve() {
  let t = amb.time, w = amb.wx;
  if (t === 'klok') t = clockPhase();
  if (w === 'buiten') w = amb.real || 'zon';
  return { t, w };
}
export function applyAmbience() {
  const { t, w } = amb.now = resolve(), T = TIMES[t], wet = w === 'regen', grey = w !== 'zon';
  const mixGrey = (hex, k, to = 0x9aa4ad) => C.setHex(hex).lerp(C2.setHex(to).multiplyScalar(t === 'nacht' ? .12 : t === 'avond' ? .6 : 1), k);
  skyMat.uniforms.top.value.copy(mixGrey(T.top, grey ? .75 : 0));
  skyMat.uniforms.mid.value.copy(mixGrey(T.mid, grey ? .7 : 0));
  skyMat.uniforms.hor.value.copy(mixGrey(T.hor, grey ? .55 : 0, 0xb4bcc2));
  SUN_DIR.set(...T.sun).normalize(); skyMat.uniforms.sun.value.copy(grey ? SUN_DIR.clone().setY(-1) : SUN_DIR);
  sun.color.setHex(T.sc); sun.intensity = T.si * (grey ? .35 : 1);
  hemi.color.setHex(T.hs); hemi.groundColor.setHex(T.hg); hemi.intensity = T.hi * (grey ? 1.15 : 1);
  renderer.toneMappingExposure = T.exp * (grey && t === 'dag' ? .95 : 1);
  const fogC = skyMat.uniforms.hor.value; scene.fog.color.copy(fogC); scene.background = fogC.clone();
  const fn = scene.userData.fogNear ?? 180, ff = scene.userData.fogFar ?? 1400;
  scene.fog.near = fn * (wet ? .2 : grey ? .75 : 1); scene.fog.far = ff * (wet ? .35 : grey ? .75 : 1) * (t === 'nacht' ? .7 : 1);
  for (const m of Object.values(facadeMats)) m.emissiveIntensity = T.win;
  glowMat.visible = T.lamp; glowMat.size = t === 'nacht' ? 6 : 4; lampHeadMat.emissiveIntensity = T.lamp ? 1.4 : 0;
  stars.visible = T.stars && !grey; rain.visible = wet;
  rainMat.uniforms.col.value.setHex(t === 'nacht' ? 0x6f7e92 : 0xaebdcc);
  headLight.intensity = T.head * 9;
  // wolken
  const U = skyMat.uniforms; U.cover.value = w === 'regen' ? .95 : w === 'bewolkt' ? .82 : t === 'nacht' ? .3 : .42;
  U.cloud.value.setHex(t === 'nacht' ? 0x2a3348 : t === 'avond' ? 0xffd0b0 : 0xffffff); U.cshade.value.setHex(t === 'nacht' ? 0x121828 : t === 'avond' ? 0x8a6a78 : grey ? 0x8d969e : 0xb7c2cc);
  if (grey) U.cloud.value.lerp(C2.setHex(0x9aa3ab).multiplyScalar(t === 'nacht' ? .2 : 1), .6);
  // natte weg: glanzend met weerspiegelde lucht
  const env = wet ? skyEnv() : null;
  for (const m of roadMats.values()) { m.roughness = wet ? .38 : .95; m.envMap = env; m.envMapIntensity = wet ? (t === 'nacht' ? .25 : .5) : 0; m.color.setScalar(wet ? .55 : 1); m.needsUpdate = true; }
  rainSound(wet);
}
let envRT = null;
function skyEnv() {
  // equirect-kaart uit de huidige luchtkleuren, met wat wolkenvlekken
  const U = skyMat.uniforms, c = document.createElement('canvas'); c.width = 256; c.height = 128; const x = c.getContext('2d');
  const hx = v => '#' + v.getHexString(), g = x.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, hx(U.top.value)); g.addColorStop(.3, hx(U.mid.value)); g.addColorStop(.5, hx(U.hor.value)); g.addColorStop(.52, '#2a2d30'); g.addColorStop(1, '#1a1c1e');
  x.fillStyle = g; x.fillRect(0, 0, 256, 128);
  x.globalAlpha = .35; x.fillStyle = hx(U.cloud.value); for (let i = 0; i < 40; i++) { x.beginPath(); x.ellipse(Math.random() * 256, 20 + Math.random() * 40, 10 + Math.random() * 30, 4 + Math.random() * 8, 0, 0, 7); x.fill(); }
  const t = new THREE.CanvasTexture(c); t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace;
  const pm = new THREE.PMREMGenerator(renderer); if (envRT) envRT.dispose(); envRT = pm.fromEquirectangular(t); pm.dispose(); t.dispose(); return envRT.texture;
}
// basiswaarden van de mist onthouden als een wereld ze zet
export function rememberFog() { scene.userData.fogNear = scene.fog.near; scene.userData.fogFar = scene.fog.far; applyAmbience(); }

export function updateAmbience(t, cam, riderPos, yaw) {
  skyMat.uniforms.time.value = t;
  if (rain.visible) { rainMat.uniforms.t.value = t; rainMat.uniforms.cam.value.copy(cam.position); }
  if (headLight.intensity > 0) headLight.position.set(riderPos.x + Math.sin(yaw) * 6, riderPos.y + 1.6, riderPos.z + Math.cos(yaw) * 6);
}

/* ---------- klok en echt weer ---------- */
function clockPhase() {
  const d = new Date(), doy = Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 864e5);
  const dec = -23.44 * Math.cos(2 * Math.PI / 365 * (doy + 10)) * Math.PI / 180, lat = 50.82 * Math.PI / 180;
  const H = Math.acos(Math.max(-1, Math.min(1, -Math.tan(lat) * Math.tan(dec)))) * 180 / Math.PI / 15;
  const noon = 12 - d.getTimezoneOffset() / 60 - 5.19 / 15, h = d.getHours() + d.getMinutes() / 60;
  const rise = noon - H, set = noon + H;
  if (h < rise - .6 || h > set + .6) return 'nacht';
  if (h < rise + .8 || h > set - .9) return 'avond';
  return 'dag';
}
let realAt = 0, wxAt = [50.8166, 5.1866];
// echt weer op de plek van de gekozen wereld
export function setWxOrigin(o) { if (!o || (o[0] === wxAt[0] && o[1] === wxAt[1])) return; wxAt = o; realAt = 0; amb.real = null; if (amb.wx === 'buiten') fetchReal(); }
async function fetchReal() {
  if (Date.now() - realAt < 15 * 60e3 && amb.real) return; realAt = Date.now();
  try {
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${wxAt[0]}&longitude=${wxAt[1]}&current=precipitation,weather_code,cloud_cover`);
    const c = (await r.json()).current, wc = c.weather_code;
    amb.real = c.precipitation > .05 || (wc >= 51 && wc <= 67) || (wc >= 80 && wc <= 99) ? 'regen' : c.cloud_cover > 75 ? 'bewolkt' : 'zon';
    log('Echt weer: ' + amb.real + ' (code ' + wc + ', ' + c.cloud_cover + '% bewolkt)');
  } catch (e) { log('Weer ophalen mislukt: ' + e.message); amb.real = amb.real || 'zon'; }
  applyAmbience();
}
export function setAmbience(time, wx) {
  if (time) { amb.time = time; store.set('ambTime', time); }
  if (wx) { amb.wx = wx; store.set('ambWx', wx); if (wx === 'buiten') { realAt = 0; fetchReal(); } }
  applyAmbience();
}
setInterval(() => { if (amb.wx === 'buiten') fetchReal(); const r = resolve(); if (r.t !== amb.now.t || r.w !== amb.now.w) applyAmbience(); }, 60e3);
if (amb.wx === 'buiten') fetchReal();

/* ---------- regengeluid (gefilterde ruis) ---------- */
let ac = null, rg = null, wantRain = false;
function rainSound(on) {
  wantRain = on; if (!ac && !on) return;
  try {
    if (!ac) {
      ac = new AudioContext(); const len = ac.sampleRate * 2, buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
      let b = 0; for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b = (b + .02 * w) / 1.02; d[i] = b * 3.5 + w * .25; }
      const src = ac.createBufferSource(); src.buffer = buf; src.loop = true;
      const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600;
      const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 300;
      rg = ac.createGain(); rg.gain.value = 0; src.connect(hp).connect(lp).connect(rg).connect(ac.destination); src.start();
    }
    if (ac.state === 'suspended') ac.resume();
    rg.gain.setTargetAtTime(on && store.get('rainSnd', true) ? .16 : 0, ac.currentTime, .8);
  } catch (e) { }
}
document.addEventListener('pointerdown', () => { if (wantRain) rainSound(true); }, { passive: true });
