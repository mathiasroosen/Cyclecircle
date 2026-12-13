// Matchdag op Stayen: tribunes, lichtmasten, supporters in geel-blauw en stadiongeluid
import * as THREE from 'three';
import { $, toast } from './state.js';

let S = null; // actieve stadionscene
let seed = 4242; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const YELLOW = 0xffd400, BLUE = 0x0a3d91;

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
const pitchTex = () => canvasTex(64, 64, (x, w, h) => { x.fillStyle = '#3f8f35'; x.fillRect(0, 0, w, h); x.fillStyle = '#4a9c3d'; x.fillRect(0, 0, w / 2, h); });
// Zitjes in geel en blauw met grote letters STVV over de hoofdtribune
const seatTex = (text) => canvasTex(1024, 128, (x, w, h) => {
  for (let r = 0; r < 16; r++) for (let c = 0; c < 128; c++) {
    x.fillStyle = (Math.floor(c / 16) % 2) ? '#0a3d91' : '#ffd400';
    x.fillRect(c * 8 + 1, r * 8 + 1, 6, 6);
  }
  if (text) { x.font = '900 104px Inter, Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#ffd400'; x.strokeStyle = '#0a3d91'; x.lineWidth = 10; x.strokeText(text, w / 2, h / 2 + 4); x.fillText(text, w / 2, h / 2 + 4); }
});
const flagTex = () => canvasTex(128, 80, (x, w, h) => {
  x.fillStyle = '#ffd400'; x.fillRect(0, 0, w, h / 2); x.fillStyle = '#0a3d91'; x.fillRect(0, h / 2, w, h / 2);
  x.font = '900 34px Inter, Arial, sans-serif'; x.textAlign = 'center'; x.fillStyle = '#ffffff'; x.fillText('STVV', w / 2, h / 2 + 12);
});
const glowTex = () => canvasTex(64, 64, (x, w, h) => { const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,240,1)'); g.addColorStop(.25, 'rgba(255,250,220,.6)'); g.addColorStop(1, 'rgba(255,250,220,0)'); x.fillStyle = g; x.fillRect(0, 0, w, h); });

// Hoofdas van het veld bepalen uit de polygoon
function frameOf(poly) {
  let cx = 0, cz = 0; for (const p of poly) { cx += p[0]; cz += p[1]; } cx /= poly.length; cz /= poly.length;
  let best = 0, ax = [1, 0];
  for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l > best) { best = l; ax = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; } }
  const pr = [-ax[1], ax[0]]; let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
  for (const p of poly) { const u = (p[0] - cx) * ax[0] + (p[1] - cz) * ax[1], v = (p[0] - cx) * pr[0] + (p[1] - cz) * pr[1]; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
  const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
  return { c: [cx + ax[0] * cu + pr[0] * cv, cz + ax[1] * cu + pr[1] * cv], ax, pr, L: u1 - u0, B: v1 - v0 };
}
const pip = (x, z, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const a = p[i], b = p[j]; if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };

export function buildStadium(world, r, google) {
  S = null; if (!r.city || !r.city.landuse) return;
  const st = r.city.landuse.find(l => l.c === 'stadium' && /stayen/i.test(l.n || '')) || r.city.landuse.find(l => l.c === 'stadium');
  if (!st) return;
  seed = 4242;
  let cx = 0, cz = 0; for (const p of st.p) { cx += p[0]; cz += p[1]; } cx /= st.p.length; cz /= st.p.length;
  const pitch = r.city.landuse.filter(l => l.c === 'pitch').map(l => { let x = 0, z = 0; for (const p of l.p) { x += p[0]; z += p[1]; } return { l, d: Math.hypot(x / l.p.length - cx, z / l.p.length - cz) }; }).sort((a, b) => a.d - b.d)[0];
  const F = frameOf(pitch && pitch.d < 80 ? pitch.l.p : st.p);
  if (!(pitch && pitch.d < 80)) { F.L = Math.min(F.L, 105); F.B = Math.min(F.B, 68); }
  const y0 = st.y ?? r.h[r.nearest(cx, cz, 2000)[1]];
  const g = new THREE.Group(); g.position.set(F.c[0], y0, F.c[1]); g.rotation.y = Math.atan2(F.ax[0], F.ax[1]) - Math.PI / 2; // lokaal: x = lengte, z = breedte
  const L = F.L, B = F.B;
  const crowd = []; // posities van toeschouwers (lokaal)
  if (!google) {
    // grasmat met maaistroken en lijnen
    const pt = pitchTex(); pt.repeat.set(L / 11, 1);
    const pm = new THREE.Mesh(new THREE.PlaneGeometry(L + 6, B + 6).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map: pt, polygonOffset: true, polygonOffsetFactor: -4 }));
    pm.position.y = .25; pm.receiveShadow = true; g.add(pm);
    const lineM = new THREE.MeshBasicMaterial({ color: 0xf4f4f4 });
    const line = (x, z, w, d) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), lineM); m.position.set(x, .3, z); g.add(m); };
    line(0, -B / 2, L, .15); line(0, B / 2, L, .15); line(-L / 2, 0, .15, B); line(L / 2, 0, .15, B); line(0, 0, .15, B);
    for (const s of [-1, 1]) { line(s * (L / 2 - 8.25), 0, .15, 40.3); line(s * (L / 2 - 16.5 / 2), -20.15, 16.5, .15); line(s * (L / 2 - 16.5 / 2), 20.15, 16.5, .15); }
    const ring = new THREE.Mesh(new THREE.RingGeometry(9.1, 9.25, 48).rotateX(-Math.PI / 2), lineM); ring.position.y = .3; g.add(ring);
    // doelen
    const postM = new THREE.MeshLambertMaterial({ color: 0xffffff });
    for (const s of [-1, 1]) { const gl = new THREE.Group(); gl.position.set(s * L / 2, 0, 0); for (const z of [-3.66, 3.66]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(.06, .06, 2.44, 8), postM); p.position.set(0, 1.47, z); gl.add(p); } const bar = new THREE.Mesh(new THREE.CylinderGeometry(.06, .06, 7.32, 8), postM); bar.rotation.x = Math.PI / 2; bar.position.y = 2.69; gl.add(bar); g.add(gl); }
    // vier tribunes
    const roofM = new THREE.MeshLambertMaterial({ color: 0x3a4048, side: THREE.DoubleSide }), wallM = new THREE.MeshLambertMaterial({ color: 0x0a3d91 });
    const stands = [{ len: L, off: B / 2 + 7, rot: 0, text: 'STVV' }, { len: L, off: B / 2 + 7, rot: Math.PI, text: 'KANARIES' }, { len: B, off: L / 2 + 7, rot: Math.PI / 2, text: '' }, { len: B, off: L / 2 + 7, rot: -Math.PI / 2, text: '' }];
    for (const s of stands) {
      const sg = new THREE.Group(); sg.rotation.y = s.rot; g.add(sg);
      const depth = 20, hgt = 13;
      // schuine zitvlakken
      const ramp = new THREE.PlaneGeometry(s.len, Math.hypot(depth, hgt)); const tex = seatTex(s.text); tex.repeat.set(1, 1);
      const rm = new THREE.Mesh(ramp, new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide }));
      rm.rotation.x = -Math.PI / 2 + Math.atan2(hgt, depth); rm.position.set(0, hgt / 2 + 1, -(s.off + depth / 2)); rm.receiveShadow = true; rm.castShadow = true; sg.add(rm);
      const back = new THREE.Mesh(new THREE.BoxGeometry(s.len, hgt + 5, .6), wallM); back.position.set(0, (hgt + 5) / 2, -(s.off + depth + .3)); back.castShadow = true; sg.add(back);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(s.len + 2, .5, depth + 6), roofM); roof.position.set(0, hgt + 6, -(s.off + depth / 2 - 2)); roof.rotation.x = -.06; roof.castShadow = true; sg.add(roof);
      for (const sd of [-1, 1]) { const side = new THREE.Mesh(new THREE.BoxGeometry(.6, hgt + 5, depth), wallM); side.position.set(sd * s.len / 2, (hgt + 5) / 2, -(s.off + depth / 2)); sg.add(side); }
      // toeschouwers in de tribune
      for (let row = 0; row < 14; row++) for (let i = 0; i < s.len / .9; i++) {
        if (rnd() < .18) continue;
        const t = (row + .5) / 14, x = -s.len / 2 + .5 + i * .9, z = -(s.off + .5 + t * depth), yy = 1.4 + t * hgt;
        const v = new THREE.Vector3(x, yy, z).applyAxisAngle(new THREE.Vector3(0, 1, 0), s.rot);
        crowd.push([v.x, v.y, v.z, s.rot]);
      }
    }
    // lichtmasten
    const mastM = new THREE.MeshLambertMaterial({ color: 0x9aa3ab }), panelM = new THREE.MeshBasicMaterial({ color: 0xfffbe6 }), gm = new THREE.SpriteMaterial({ map: glowTex(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const x = sx * (L / 2 + 16), z = sz * (B / 2 + 26);
      const m = new THREE.Mesh(new THREE.CylinderGeometry(.5, .8, 40, 8), mastM); m.position.set(x, 20, z); m.castShadow = true; g.add(m);
      const p = new THREE.Mesh(new THREE.BoxGeometry(5, 3.5, .6), panelM); p.position.set(x, 41, z); p.lookAt(0, 0, 0); g.add(p);
      const glow = new THREE.Sprite(gm); glow.scale.set(26, 26, 1); glow.position.set(x * .97, 41, z * .97); g.add(glow);
    }
  }
  world.add(g);

  // Supporters rond het stadion en langs de weg (wereldcoördinaten)
  const fans = [];
  let tries = 0; const poly = st.p;
  while (fans.length < 420 && tries++ < 20000) {
    const a = rnd() * 6.283, rr = Math.max(F.L, F.B) / 2 + 28 + rnd() * 55;
    const x = F.c[0] + Math.cos(a) * rr, z = F.c[1] + Math.sin(a) * rr;
    if (pip(x, z, poly) && !google) continue;
    if (r.nearest(x, z, 4)[0] < 3.2) continue;
    fans.push({ x, z, yaw: Math.atan2(F.c[0] - x, F.c[1] - z) + (rnd() - .5) * 1.2, gy: google ? null : (r.groundAt ? r.groundAt(x, z) : y0) });
  }
  // stroom supporters langs het parcours richting stadion
  const [, bi] = r.nearest(F.c[0], F.c[1], 2000);
  for (let k = -60; k <= 60 && bi >= 0; k += 1) {
    const i = (bi + k + r.N) % r.N, p = r.pts[i], q = r.pts[(i + 1) % r.N], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    if (Math.hypot(p[0] - F.c[0], p[1] - F.c[1]) > 260 || Math.hypot(q[0] - p[0], q[1] - p[1]) > 8) continue;
    for (const sd of [1, -1]) { if (rnd() < .45) continue; const off = 4.6 + rnd() * 1.6; fans.push({ x: p[0] - (q[1] - p[1]) / l * off * sd, z: p[1] + (q[0] - p[0]) / l * off * sd, yaw: Math.atan2(F.c[0] - p[0], F.c[1] - p[1]) + (rnd() - .5), road: true, gy: google ? null : r.h[i] + .2 }); }
  }
  const n = fans.length;
  const mk = (geo, mat) => { const m = new THREE.InstancedMesh(geo, mat, n); m.castShadow = true; m.frustumCulled = false; world.add(m); return m; };
  const legs = mk(new THREE.BoxGeometry(.34, .85, .2), new THREE.MeshLambertMaterial({ color: 0xffffff }));
  const body = mk(new THREE.CapsuleGeometry(.2, .42, 4, 8), new THREE.MeshLambertMaterial({ color: 0xffffff }));
  const head = mk(new THREE.SphereGeometry(.13, 12, 10), new THREE.MeshLambertMaterial({ color: 0xffffff }));
  const scarf = mk(new THREE.TorusGeometry(.13, .05, 6, 12), new THREE.MeshLambertMaterial({ color: 0xffffff }));
  const arms = new THREE.InstancedMesh(new THREE.CapsuleGeometry(.055, .5, 3, 6), new THREE.MeshLambertMaterial({ color: 0xffffff }), n * 2); arms.castShadow = true; arms.frustumCulled = false; world.add(arms);
  const col = new THREE.Color(), skins = [0xf1c8a6, 0xe0ac86, 0xc68a62, 0x8d5a3b, 0xf6d5bd], jeans = [0x22324d, 0x1b1d22, 0x3b4a63, 0x4a4036];
  fans.forEach((f, i) => {
    const shirt = rnd(); col.setHex(shirt < .55 ? YELLOW : shirt < .85 ? BLUE : shirt < .93 ? 0xffffff : 0x22262c); body.setColorAt(i, col);
    col.setHex(skins[Math.floor(rnd() * skins.length)]); head.setColorAt(i, col); if (rnd() < .5) col.setHex(shirt < .55 ? YELLOW : shirt < .85 ? BLUE : 0xffffff); arms.setColorAt(2 * i, col); arms.setColorAt(2 * i + 1, col);
    col.setHex(jeans[Math.floor(rnd() * jeans.length)]); legs.setColorAt(i, col);
    col.setHex(rnd() < .5 ? YELLOW : BLUE); scarf.setColorAt(i, col);
    f.ph = rnd() * 6.28; f.h = .92 + rnd() * .16; f.y = f.gy; f.armsUp = rnd() < .15;
  });
  // vlaggen
  const flagM = new THREE.MeshLambertMaterial({ map: flagTex(), side: THREE.DoubleSide });
  const flags = []; for (let i = 0; i < Math.min(40, n); i += 1) { const f = fans[Math.floor(rnd() * n)]; const fg = new THREE.Group(); const pole = new THREE.Mesh(new THREE.CylinderGeometry(.02, .02, 2.2, 5), new THREE.MeshLambertMaterial({ color: 0x777777 })); pole.position.y = 1.1; const cloth = new THREE.Mesh(new THREE.PlaneGeometry(1.1, .68, 6, 1), flagM); cloth.position.set(.56, 1.85, 0); fg.add(pole, cloth); fg.userData = { f, cloth, ph: rnd() * 6 }; world.add(fg); flags.push(fg); }
  // toeschouwers in de tribunes
  let stand = null;
  if (crowd.length) {
    stand = new THREE.InstancedMesh(new THREE.BoxGeometry(.42, .62, .32), new THREE.MeshLambertMaterial({ color: 0xffffff }), crowd.length);
    crowd.forEach((c, i) => { const v = rnd(); col.setHex(v < .62 ? YELLOW : v < .9 ? BLUE : v < .95 ? 0xffffff : 0x2a2a2a); stand.setColorAt(i, col); c.push(rnd() * 6.28); });
    stand.frustumCulled = false; g.add(stand);
  }
  S = { center: F.c, y0, fans, flags, meshes: { legs, body, head, scarf, arms }, stand, crowd, google, ready: 0 };
  updateStadium(0, 0, null, 0);
}

const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), Sc = new THREE.Vector3(1, 1, 1), E = new THREE.Euler();
// t = tijd (s), riderPos = {x,z}, groundAt(x,z) voor hoogtes
export function updateStadium(t, dt, riderPos, excite, groundAt) {
  if (!S) return;
  const { fans, meshes } = S;
  // in Google-modus hoogtes stap voor stap ophalen
  if (groundAt) for (let k = 0; k < 25 && S.ready < fans.length; k++) { const f = fans[S.ready]; const y = groundAt(f.x, f.z); if (y == null) break; f.y = y; S.ready++; }
  const jump = excite > .5;
  for (let i = 0; i < fans.length; i++) {
    const f = fans[i]; const gy = f.y ?? S.y0; if (f.y === null && S.google) { M4.makeScale(0, 0, 0); for (const [k, m] of Object.entries(meshes)) { if (k === 'arms') { m.setMatrixAt(2 * i, M4); m.setMatrixAt(2 * i + 1, M4); } else m.setMatrixAt(i, M4); } continue; }
    const hop = jump ? Math.max(0, Math.sin(t * 9 + f.ph)) * .35 : Math.max(0, Math.sin(t * 2.2 + f.ph)) * .04;
    const base = gy + hop, s = f.h;
    E.set(0, f.yaw + Math.sin(t * .7 + f.ph) * .15, 0); Q.setFromEuler(E); Sc.set(s, s, s);
    P.set(f.x, base + .43 * s, f.z); M4.compose(P, Q, Sc); meshes.legs.setMatrixAt(i, M4);
    P.set(f.x, base + 1.18 * s, f.z); M4.compose(P, Q, Sc); meshes.body.setMatrixAt(i, M4);
    P.set(f.x, base + 1.66 * s, f.z); M4.compose(P, Q, Sc); meshes.head.setMatrixAt(i, M4);
    E.set(Math.PI / 2, f.yaw, 0); Q.setFromEuler(E); P.set(f.x, base + 1.5 * s, f.z); M4.compose(P, Q, Sc); meshes.scarf.setMatrixAt(i, M4);
    const up = jump || f.armsUp, cy = Math.cos(f.yaw), sy = Math.sin(f.yaw);
    for (const sd of [-1, 1]) {
      const off = .27 * s * sd, sw = up ? 0 : Math.sin(t * 1.3 + f.ph) * .08;
      E.set(sw, f.yaw, up ? -sd * .35 : sd * .08, 'YXZ'); Q.setFromEuler(E); Sc.set(s, s, s);
      P.set(f.x + cy * off, base + (up ? 1.86 : 1.12) * s, f.z - sy * off); M4.compose(P, Q, Sc);
      meshes.arms.setMatrixAt(2 * i + (sd > 0 ? 1 : 0), M4);
    }
  }
  for (const m of Object.values(meshes)) m.instanceMatrix.needsUpdate = true;
  for (const fg of S.flags) { const { f, cloth, ph } = fg.userData; fg.position.set(f.x + .25, (f.y ?? S.y0) + .6, f.z); fg.rotation.y = f.yaw + 1.2; fg.visible = !(S.google && f.y === null); cloth.rotation.y = Math.sin(t * 3 + ph) * .3; fg.position.y += jump ? Math.max(0, Math.sin(t * 9 + ph)) * .3 : 0; }
  if (S.stand && (!riderPos || Math.hypot(riderPos.x - S.center[0], riderPos.z - S.center[1]) < 900)) {
    S.crowd.forEach((c, i) => { const hop = (jump ? Math.max(0, Math.sin(t * 8 + c[4])) * .45 : Math.max(0, Math.sin(t * 3 + c[4])) * .05); E.set(0, c[3], 0); Q.setFromEuler(E); P.set(c[0], c[1] + .31 + hop, c[2]); Sc.set(1, 1, 1); M4.compose(P, Q, Sc); S.stand.setMatrixAt(i, M4); });
    S.stand.instanceMatrix.needsUpdate = true;
  }
}
export function stadiumDist(p) { return S ? Math.hypot(p.x - S.center[0], p.z - S.center[1]) : 1e9; }
export const hasStadium = () => !!S;

/* ---------- wedstrijd ---------- */
export const match = { min: 0, home: 0, away: 0, excite: 0, goalAt: -99, last: null, offset: 0, real: null, awayName: '' };
const MIN = 8; // 1 wedstrijdminuut = 8 seconden
// echte aftrap (match.real = tijdstip in ms): speelminuut volgt de klok, rust na 45'
function realMinute() {
  const e = (Date.now() - match.real) / 60000;
  if (e < 0) return 0; if (e <= 46) return Math.max(1, Math.ceil(e)); if (e < 61) return 45; return Math.min(99, Math.ceil(e - 15));
}
export function tickMatch(t, near) {
  const m = match.real ? realMinute() : Math.floor((t + match.offset) / MIN) % 100; // 0-90 + rust
  if (m < match.min) { match.home = 0; match.away = 0; }
  if (m !== match.min) {
    match.min = m;
    if (m > 2 && m <= 90 && t - match.goalAt > 60) {
      const p = rnd();
      if (p < .035) goal('home', t, near); else if (p < .047) goal('away', t, near);
    }
  }
  match.excite = Math.max(0, 1 - (t - match.goalAt) / 14) * (match.last === 'home' ? 1 : 0);
}
export function forceGoal(t, near) { goal('home', t, near); }
function goal(side, t, near) {
  match[side]++; match.goalAt = t; match.last = side;
  if (side === 'home') { audio.goal(); if (near) toast('GOAL voor STVV! ' + match.home + ' - ' + match.away, 3500); }
  else { audio.groan(); if (near) toast('Tegendoelpunt… ' + match.home + ' - ' + match.away + '. Kom op Kanaries!', 3000); }
}
export function scoreText() { const m = match.min; return 'STVV ' + match.home + ' - ' + match.away + ' ' + (match.awayName || 'Bezoekers') + ' · ' + (m > 92 ? 'einde' : m === 45 && match.real && (Date.now() - match.real) / 60000 > 46 ? 'rust' : m === 45 && !match.real ? 'rust' : m + "'"); }
// start de (gesimuleerde) match zodat het nu speelminuut 'min' is
export function setMatchMinute(t, min) { match.real = null; match.offset = min * MIN - t; match.home = 0; match.away = 0; match.min = min; }

/* ---------- stadiongeluid (gesynthetiseerd met Web Audio) ---------- */
export const audio = (() => {
  let ctx = null, master = null, roarG = null, murmurG = null, chantT = 0, enabled = true, vol = 0;
  const synthG = [], custom = { sfeer: null, goal: null, lied: null }; let sfeerG = null, sfeerSrc = null;
  let room = null, rumbleG = null, babbleG = null;
  function noiseBuf(sec) {
    const b = ctx.createBuffer(1, ctx.sampleRate * sec, ctx.sampleRate), d = b.getChannelData(0); let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; b0 = .99765 * b0 + w * .099; b1 = .963 * b1 + w * .2965; b2 = .57 * b2 + w * 1.0527; d[i] = (b0 + b1 + b2 + w * .1848) * .18; }
    return b;
  }
  function loop(buf, f, q, gain, type = 'bandpass') { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; const bp = ctx.createBiquadFilter(); bp.type = type; bp.frequency.value = f; bp.Q.value = q; const g = ctx.createGain(); g.gain.value = gain; s.connect(bp).connect(g).connect(room); s.start(); return g; }
  // galm van een open stadion: stereo, ~2,4 s, hoge tonen sterven sneller uit
  function impulse(c, sec = 2.4) {
    const n = c.sampleRate * sec | 0, b = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); let lp = 0; for (let i = 0; i < n; i++) { const t = i / n, w = Math.random() * 2 - 1; lp += (w - lp) * (.5 - .42 * t); d[i] = lp * Math.pow(1 - t, 2.6) * (i < c.sampleRate * .012 ? i / (c.sampleRate * .012) : 1); } }
    return b;
  }
  const VOW = { a: [800, 1250, 2600], o: [500, 900, 2500], e: [480, 1850, 2600], i: [320, 2300, 3000], u: [350, 800, 2300] };
  // Geroezemoes: tientallen losse stemmen die lettergrepen 'praten' door wisselende klinkerfilters.
  // Eén keer offline gerenderd (8 s, naadloos), daarna als lus afgespeeld.
  async function renderBabble() {
    const L = 8, sr = 22050, oc = new OfflineAudioContext(2, L * sr, sr);
    const out = oc.createGain(); out.gain.value = 2.4; out.connect(oc.destination);
    const keys = Object.keys(VOW);
    for (let v = 0; v < 46; v++) {
      const f0 = 95 + Math.random() * (Math.random() < .35 ? 170 : 70), o = oc.createOscillator(); o.type = 'sawtooth';
      const env = oc.createGain(); env.gain.value = 0; const pan = oc.createStereoPanner(); pan.pan.value = Math.random() * 2 - 1;
      const f1 = oc.createBiquadFilter(), f2 = oc.createBiquadFilter(); f1.type = f2.type = 'bandpass'; f1.Q.value = 6; f2.Q.value = 9;
      const g2 = oc.createGain(); g2.gain.value = .55; o.connect(f1).connect(env); o.connect(f2).connect(g2).connect(env); env.connect(pan).connect(out);
      let t = Math.random() * 1.5 + .05; const loud = .05 + Math.random() * .07;
      while (t < L - .4) {
        const syl = .1 + Math.random() * .17, vw = VOW[keys[Math.random() * 5 | 0]], pf = f0 * (1 + (Math.random() - .5) * .25);
        o.frequency.setValueAtTime(pf, t); o.frequency.linearRampToValueAtTime(pf * (.9 + Math.random() * .15), t + syl);
        f1.frequency.setValueAtTime(vw[0], t); f2.frequency.setValueAtTime(vw[1], t);
        env.gain.setValueAtTime(0, t); env.gain.linearRampToValueAtTime(loud, t + .03); env.gain.setValueAtTime(loud * .8, t + syl - .04); env.gain.linearRampToValueAtTime(0, t + syl);
        t += syl + (Math.random() < .2 ? .25 + Math.random() * .9 : .02 + Math.random() * .06);
      }
      o.start(0); o.stop(L);
    }
    return oc.startRendering();
  }
  let clapBuf = null;
  function makeClap() { // één handklap: drie snelle pieken van gekleurde ruis
    const n = ctx.sampleRate * .09 | 0, b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) { const t = i / ctx.sampleRate, w = Math.random() * 2 - 1, env = t < .012 ? (Math.exp(-((t % .004) * 900)) * .8) : Math.exp(-(t - .012) * 55); d[i] = w * env; }
    return b;
  }
  function init() {
    if (ctx) return; ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = 0;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; master.connect(comp).connect(ctx.destination);
    room = ctx.createGain(); const dry = ctx.createGain(); dry.gain.value = .7; const rev = ctx.createConvolver(); rev.buffer = impulse(ctx); const wet = ctx.createGain(); wet.gain.value = .55;
    room.connect(dry).connect(master); room.connect(rev).connect(wet).connect(master);
    const nb = noiseBuf(4); clapBuf = makeClap();
    rumbleG = loop(nb, 320, .7, .12, 'lowpass');   // lage, verre achtergrond
    murmurG = ctx.createGain(); murmurG.gain.value = .9; murmurG.connect(room);
    babbleG = ctx.createGain(); babbleG.gain.value = 1; babbleG.connect(murmurG);
    rumbleG.disconnect(); rumbleG.connect(murmurG);
    renderBabble().then(buf => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.connect(babbleG); s.start(); }).catch(() => { });
    synthG.push(murmurG);
    sfeerG = ctx.createGain(); sfeerG.gain.value = 0; sfeerG.connect(master);
    loadCustom();
    roarG = ctx.createGain(); roarG.gain.value = 0; roarG.connect(room);
    { const s = ctx.createBufferSource(); s.buffer = nb; s.loop = true; const bp = ctx.createBiquadFilter(); bp.type = 'lowpass'; bp.frequency.value = 1400; bp.Q.value = .5; const g = ctx.createGain(); g.gain.value = .12; s.connect(bp).connect(g).connect(roarG); s.start(); }
  }
  // supportersvak dat klapt: tientallen handen, net niet gelijk
  function clap(at, g = .5, n = 34) {
    for (let k = 0; k < n; k++) {
      const s = ctx.createBufferSource(); s.buffer = clapBuf; s.playbackRate.value = .8 + Math.random() * .5;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900 + Math.random() * 1600; bp.Q.value = 1.2;
      const e = ctx.createGain(); e.gain.value = g * (.25 + Math.random() * .35) / Math.sqrt(n) * 3; const pn = ctx.createStereoPanner(); pn.pan.value = Math.random() * 1.6 - .8;
      s.connect(bp).connect(e).connect(pn).connect(room); s.start(at + Math.abs(Math.random() + Math.random() - 1) * .045);
    }
  }
  // grote trom: toonhoogte die zakt + klik van het vel
  function drum(at, g = .9) {
    const o = ctx.createOscillator(); o.frequency.setValueAtTime(130, at); o.frequency.exponentialRampToValueAtTime(52, at + .18);
    const e = ctx.createGain(); e.gain.setValueAtTime(0, at); e.gain.linearRampToValueAtTime(g, at + .004); e.gain.exponentialRampToValueAtTime(.001, at + .5); o.connect(e).connect(room); o.start(at); o.stop(at + .55);
    const s = ctx.createBufferSource(); s.buffer = clapBuf; s.playbackRate.value = .35; const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1500; const k = ctx.createGain(); k.gain.value = g * .5; s.connect(lp).connect(k).connect(room); s.start(at);
  }
  // Massa die zingt: veel stemmen (mannen en vrouwen), elk met eigen toonhoogte-afwijking, vibrato en inzet,
  // door een klinkerfilter (o-a-e) en de stadiongalm
  function sing(notes, at, beat, vowels = 'oaeo', loud = 1) {
    const out = ctx.createGain(); out.gain.value = loud;
    const F = [0, 1, 2].map(i => { const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = [5, 7, 9][i]; const g = ctx.createGain(); g.gain.value = [1, .6, .25][i]; out.connect(f).connect(g).connect(room); return f; });
    let tt = at, k = 0; const times = [];
    for (const [midi, len] of notes) { const vw = VOW[vowels[k++ % vowels.length]]; F.forEach((f, i) => f.frequency.setTargetAtTime(vw[i], tt, .025)); times.push([tt, midi, len * beat]); tt += len * beat; }
    const N = 30;
    for (let v = 0; v < N; v++) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; const man = Math.random() < .7, cents = (Math.random() - .5) * 55, late = Math.random() * .07;
      const lfo = ctx.createOscillator(); lfo.frequency.value = 4.5 + Math.random() * 2; const lg = ctx.createGain(); lg.gain.value = 12 + Math.random() * 14; lfo.connect(lg).connect(o.detune);
      const e = ctx.createGain(); e.gain.value = 0; o.connect(e).connect(out); const amp = .028 * (.6 + Math.random() * .6);
      for (const [t0, midi, d] of times) {
        const f = 440 * Math.pow(2, (midi - 69 + cents / 100 + (Math.random() - .5) * .2) / 12) * (man ? .5 : 1);
        o.frequency.setTargetAtTime(f, t0 + late, .02);
        e.gain.setTargetAtTime(amp, t0 + late, .035); e.gain.setTargetAtTime(amp * .35, t0 + late + d * .78, .04);
      }
      e.gain.setTargetAtTime(0, tt + late, .12); o.start(at); lfo.start(at); o.stop(tt + 1); lfo.stop(tt + 1);
    }
    return tt;
  }
  // kort spreekkoor ("Ka-na-ries!"): drie geroepen lettergrepen met dalende toon
  function shout(at, vowels = 'aai', pitch = 62) { return sing([[pitch, 1], [pitch, 1], [pitch - 3, 2]], at, .3, vowels, 1.8); }
  function play(buf, g = 1) { const s = ctx.createBufferSource(); s.buffer = buf; const gg = ctx.createGain(); gg.gain.value = g; s.connect(gg).connect(master); s.start(); return s; }
  function applySfeer() {
    if (sfeerSrc) { try { sfeerSrc.stop(); } catch (e) { } sfeerSrc = null; }
    if (custom.sfeer) { sfeerSrc = ctx.createBufferSource(); sfeerSrc.buffer = custom.sfeer; sfeerSrc.loop = true; sfeerSrc.connect(sfeerG); sfeerSrc.start(); sfeerG.gain.value = 1; for (const g of synthG) g.gain.value = 0; }
    else sfeerG.gain.value = 0;
  }
  async function loadCustom() {
    for (const k of Object.keys(custom)) { try { const ab = await idbGet(k); if (ab) custom[k] = await ctx.decodeAudioData(ab.slice(0)); } catch (e) { } }
    applySfeer();
  }
  function chant() {
    if (custom.lied) { play(custom.lied, 1); return; }
    const now = ctx.currentTime + .05, beat = .32;
    const songs = [
      [[67, 1], [67, 1], [64, 2], [67, 1], [67, 1], [64, 2], [69, 1], [67, 1], [65, 1], [64, 1], [62, 4]],
      [[64, 1], [64, 1], [67, 2], [64, 1], [64, 1], [67, 2], [72, 2], [71, 1], [69, 1], [67, 4]],
      [[60, 2], [64, 2], [67, 4], [60, 2], [64, 2], [67, 4]],
    ];
    const notes = songs[Math.floor(Math.random() * songs.length)];
    if (Math.random() < .4) { // spreekkoor met trom: Ka-na-ries! (boem boem boem)
      let t0 = now; for (let k = 0; k < 4; k++) { shout(t0, 'aai', 62 + (k % 2)); drum(t0 + 1.25, .8); drum(t0 + 1.55, .8); drum(t0 + 1.85, .9); clap(t0 + 1.25, .5, 24); clap(t0 + 1.55, .5, 24); clap(t0 + 1.85, .55, 24); t0 += 2.4; }
      return;
    }
    const end = sing(notes, now, beat);
    for (let tt = now, k = 0; tt < end; tt += beat, k++) { clap(tt, .3, 22); if (k % 2 === 0) drum(tt, .7); }
    // daarna ritmisch handgeklap: klap-klap-klap
    for (let k = 0; k < 3; k++) { const b = end + .3 + k * 1.4; clap(b, .6); clap(b + .3, .6); clap(b + .6, .6); drum(b); }
  }
  function horn(at) { for (const f of [233, 311, 370]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1800; const e = ctx.createGain(); e.gain.setValueAtTime(0, at); e.gain.linearRampToValueAtTime(.12, at + .05); e.gain.setValueAtTime(.12, at + 1.6); e.gain.linearRampToValueAtTime(0, at + 1.8); o.connect(lp).connect(e).connect(master); o.start(at); o.stop(at + 1.9); } }
  function whistle(at) { const o = ctx.createOscillator(); o.frequency.value = 2900; const lfo = ctx.createOscillator(); lfo.frequency.value = 28; const lg = ctx.createGain(); lg.gain.value = 120; lfo.connect(lg).connect(o.frequency); const e = ctx.createGain(); e.gain.setValueAtTime(0, at); e.gain.linearRampToValueAtTime(.08, at + .02); e.gain.setValueAtTime(.08, at + .45); e.gain.linearRampToValueAtTime(0, at + .5); o.connect(e).connect(master); o.start(at); lfo.start(at); o.stop(at + .55); lfo.stop(at + .55); }
  return {
    unlock() { try { init(); ctx.resume(); } catch (e) { } },
    // eigen opname (sfeer = doorlopend, goal, lied): bewaard op dit toestel
    async setCustom(kind, file) {
      init(); await ctx.resume();
      if (!file) { custom[kind] = null; await idbSet(kind, null); if (kind === 'sfeer') applySfeer(); return 'verwijderd'; }
      const ab = await file.arrayBuffer(); const buf = await ctx.decodeAudioData(ab.slice(0));
      custom[kind] = buf; await idbSet(kind, ab); if (kind === 'sfeer') applySfeer();
      return Math.round(buf.duration) + ' s';
    },
    hasCustom(kind) { return !!custom[kind]; },
    preview(kind) { init(); ctx.resume(); if (custom[kind]) { master.gain.setTargetAtTime(.9, ctx.currentTime, .05); const s = play(custom[kind]); setTimeout(() => { try { s.stop(); } catch (e) { } }, 6000); } },
    set enabled(v) { enabled = v; }, get enabled() { return enabled; },
    update(near, t) {
      if (!ctx) return;
      const target = enabled ? near : 0; vol += (target - vol) * .05;
      master.gain.setTargetAtTime(vol * .9, ctx.currentTime, .2);
      if (vol > .05) {
        if (!custom.sfeer) murmurG.gain.setTargetAtTime(.7 + Math.sin(t * .23) * .25 + Math.sin(t * .071) * .2, ctx.currentTime, .5);
        if (t - chantT > 22 + Math.random() * 10) { chantT = t; chant(); }
        if (Math.random() < .002) whistle(ctx.currentTime + .1);
      }
    },
    goal() { if (!ctx) return; const n = ctx.currentTime; if (custom.goal) play(custom.goal, 1.2); roarG.gain.cancelScheduledValues(n); roarG.gain.setValueAtTime(0, n); roarG.gain.linearRampToValueAtTime(1.6, n + .8); roarG.gain.setTargetAtTime(0, n + 6, 2);
      sing([[69, 3], [72, 4], [74, 6]], n + .1, .45, 'aao', 2.2); // juichende massa: "aaah"
      babbleG.gain.setTargetAtTime(2.2, n, .3); babbleG.gain.setTargetAtTime(1, n + 8, 2); horn(n + .4); horn(n + 2.6); for (let k = 0; k < 16; k++) clap(n + 2 + k * .25, .5); },
    groan() { if (!ctx) return; const n = ctx.currentTime; murmurG.gain.setTargetAtTime(.25, n, .3); roarG.gain.setValueAtTime(.3, n); roarG.gain.setTargetAtTime(0, n + .5, .6); sing([[55, 2], [50, 5]], n + .1, .4, 'oo', 1.2); whistle(n + .2); },
  };
})();

/* opslag van eigen geluiden (IndexedDB) */
function idb() { return new Promise((res, rej) => { const r = indexedDB.open('cc-audio', 1); r.onupgradeneeded = () => r.result.createObjectStore('snd'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
async function idbGet(k) { const d = await idb(); return new Promise(res => { const q = d.transaction('snd').objectStore('snd').get(k); q.onsuccess = () => res(q.result); q.onerror = () => res(null); }); }
async function idbSet(k, v) { const d = await idb(); return new Promise(res => { const t = d.transaction('snd', 'readwrite'); v == null ? t.objectStore('snd').delete(k) : t.objectStore('snd').put(v, k); t.oncomplete = res; t.onerror = res; }); }
