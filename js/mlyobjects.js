// Echte straatobjecten uit Mapillary-kaartdata (lantaarnpalen, verkeersborden, banken, vuilbakken, ...)
// op hun echte plek. Wordt per vak aangeroepen vanuit mapillary.js.
import * as THREE from 'three';
import { lampHeadMat } from './world.js';

const grey = new THREE.MeshLambertMaterial({ color: 0x6f757b }), dark = new THREE.MeshLambertMaterial({ color: 0x2c3238 });
const M = {
  grey, dark,
  green: new THREE.MeshLambertMaterial({ color: 0x2f4a36 }), wood: new THREE.MeshLambertMaterial({ color: 0x7a5a3a }),
  red: new THREE.MeshLambertMaterial({ color: 0xc8231f }), yellow: new THREE.MeshLambertMaterial({ color: 0xe0b324 }),
  black: new THREE.MeshLambertMaterial({ color: 0x15171a }), conc: new THREE.MeshLambertMaterial({ color: 0x9c9a94 }),
};
const G = {
  pole6: new THREE.CylinderGeometry(.07, .1, 6, 6).translate(0, 3, 0),
  arm: new THREE.BoxGeometry(.06, .06, 1.2).translate(0, 5.95, .55),
  head: new THREE.BoxGeometry(.32, .14, .9).translate(0, 5.88, 1.05),
  pole3: new THREE.CylinderGeometry(.06, .07, 3.2, 6).translate(0, 1.6, 0),
  signPole: new THREE.CylinderGeometry(.035, .035, 2.6, 6).translate(0, 1.3, 0),
  tlBox: new THREE.BoxGeometry(.3, .9, .25).translate(0, 3.55, 0),
  seat: new THREE.BoxGeometry(1.6, .06, .42).translate(0, .45, 0), back: new THREE.BoxGeometry(1.6, .4, .05).translate(0, .72, -.2), legs: new THREE.BoxGeometry(1.4, .45, .3).translate(0, .22, 0),
  bin: new THREE.CylinderGeometry(.28, .25, .9, 10).translate(0, .45, 0),
  hyd: new THREE.CylinderGeometry(.11, .14, .75, 8).translate(0, .37, 0),
  upole: new THREE.CylinderGeometry(.12, .16, 8.5, 6).translate(0, 4.25, 0),
  box: new THREE.BoxGeometry(.45, .6, .35).translate(0, 1.15, 0), post: new THREE.CylinderGeometry(.04, .04, .9, 6).translate(0, .45, 0),
  rack: new THREE.TorusGeometry(.35, .025, 5, 12, Math.PI).translate(0, .1, 0),
  cab: new THREE.BoxGeometry(.7, 1.1, .35).translate(0, .55, 0),
  panel: new THREE.PlaneGeometry(.7, .7).translate(0, 2.35, .05),
};

// welk model hoort bij welk Mapillary-object
const KIND = [
  [/street-light/, 'light'], [/traffic-light/, 'tlight'], [/bench/, 'bench'], [/trash-can|waste/, 'bin'],
  [/fire-hydrant/, 'hyd'], [/support--(utility-)?pole/, 'upole'], [/mailbox/, 'mail'], [/bike-rack/, 'rack'], [/junction-box/, 'cab'],
  [/^(regulatory|warning|information|complementary)--/, 'sign'],
];
export const kindOf = v => { for (const [re, k] of KIND) if (re.test(v)) return k; return null; };

// verkeersbord tekenen (gecachet per soort)
const signMats = new Map();
function signMat(v) {
  const key = v.replace(/--g\d+$/, ''); if (signMats.has(key)) return signMats.get(key);
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  const W = 128, mid = 64; x.lineJoin = 'round';
  const circle = (fill, ring) => { x.beginPath(); x.arc(mid, mid, 60, 0, 7); x.fillStyle = ring; x.fill(); x.beginPath(); x.arc(mid, mid, 47, 0, 7); x.fillStyle = fill; x.fill(); };
  const text = (t, col = '#111', s = 52) => { x.fillStyle = col; x.font = `bold ${s}px Arial,sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(t, mid, mid + 3); };
  const tri = (down) => { x.beginPath(); if (down) { x.moveTo(6, 14); x.lineTo(122, 14); x.lineTo(mid, 118); } else { x.moveTo(mid, 8); x.lineTo(122, 112); x.lineTo(6, 112); } x.closePath(); x.fillStyle = '#d61f26'; x.fill(); x.beginPath(); if (down) { x.moveTo(28, 26); x.lineTo(100, 26); x.lineTo(mid, 92); } else { x.moveTo(mid, 32); x.lineTo(101, 100); x.lineTo(27, 100); } x.closePath(); x.fillStyle = '#fff'; x.fill(); };
  const spd = key.match(/maximum-speed-limit-(\d+)/);
  if (spd) { circle('#fff', '#d61f26'); text(spd[1], '#111', spd[1].length > 2 ? 40 : 52); }
  else if (/no-entry/.test(key)) { circle('#d61f26', '#d61f26'); x.fillStyle = '#fff'; x.fillRect(22, 54, 84, 20); }
  else if (/^regulatory--stop/.test(key)) { x.beginPath(); for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + i * Math.PI / 4; x.lineTo(mid + Math.cos(a) * 62, mid + Math.sin(a) * 62); } x.closePath(); x.fillStyle = '#d61f26'; x.fill(); text('STOP', '#fff', 34); }
  else if (/yield/.test(key)) tri(true);
  else if (/no-parking|no-stopping/.test(key)) { circle('#1d4fa3', '#d61f26'); x.strokeStyle = '#d61f26'; x.lineWidth = 12; x.beginPath(); x.moveTo(30, 30); x.lineTo(98, 98); if (/stopping/.test(key)) { x.moveTo(98, 30); x.lineTo(30, 98); } x.stroke(); }
  else if (/keep-right|keep-left|turn|go-straight|one-way|pass/.test(key) && /^regulatory/.test(key)) { x.beginPath(); x.arc(mid, mid, 60, 0, 7); x.fillStyle = '#1d4fa3'; x.fill(); x.save(); x.translate(mid, mid); x.rotate(/left/.test(key) ? -2.36 : /right/.test(key) ? 2.36 : 0); x.fillStyle = '#fff'; x.beginPath(); x.moveTo(0, -38); x.lineTo(24, -10); x.lineTo(9, -10); x.lineTo(9, 36); x.lineTo(-9, 36); x.lineTo(-9, -10); x.lineTo(-24, -10); x.closePath(); x.fill(); x.restore(); }
  else if (/^regulatory/.test(key)) { circle('#fff', '#d61f26'); if (/bicycle|cycl/.test(key)) text('🚲', '#111', 44); else if (/truck|heavy/.test(key)) text('🚚', '#111', 44); }
  else if (/^warning/.test(key)) { tri(false); x.fillStyle = '#111'; x.font = 'bold 40px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(/pedestrian/.test(key) ? '🚶' : /child|school/.test(key) ? '🚸' : /bicycl|cycl/.test(key) ? '🚲' : /traffic-signals/.test(key) ? '🚦' : /road-bump|uneven/.test(key) ? '⌒' : '!', mid, 78); }
  else if (/parking/.test(key)) { x.fillStyle = '#1d4fa3'; x.fillRect(6, 6, 116, 116); text('P', '#fff', 84); }
  else if (/pedestrians-crossing|crosswalk/.test(key)) { x.fillStyle = '#1d4fa3'; x.fillRect(6, 6, 116, 116); x.beginPath(); x.moveTo(mid, 16); x.lineTo(112, 108); x.lineTo(16, 108); x.closePath(); x.fillStyle = '#fff'; x.fill(); text('🚶', '#111', 40); }
  else if (/^information/.test(key)) { x.fillStyle = '#1d4fa3'; x.fillRect(6, 6, 116, 116); x.fillStyle = '#fff'; x.fillRect(20, 20, 88, 88); x.fillStyle = '#1d4fa3'; x.fillRect(30, 30, 68, 68); }
  else { x.fillStyle = '#fff'; x.fillRect(10, 30, 108, 68); x.strokeStyle = '#111'; x.lineWidth = 4; x.strokeRect(12, 32, 104, 64); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const m = new THREE.MeshLambertMaterial({ map: t, transparent: true, alphaTest: .3, side: THREE.DoubleSide });
  signMats.set(key, m); return m;
}

// bouw de objecten van één vak; geeft een groep terug
export function buildObjects(list, ground, route) {
  const g = new THREE.Group(), by = new Map();
  const add = (k, x, z, rot) => { (by.get(k) || by.set(k, []).get(k)).push([x, ground(x, z), z, rot]); };
  for (const o of list) {
    let [x, z] = o.xz; const kind = o.kind;
    // niet midden op ons parcours: naar de stoeprand schuiven
    let face = null;
    if (route && route.nearest) {
      const [q, bi] = route.nearest(x, z, 8);
      if (bi >= 0) {
        const p = route.pts[bi]; let dx = x - p[0], dz = z - p[1], l = Math.hypot(dx, dz);
        if (l < .01) { const n = route.pts[(bi + 1) % route.N]; dx = -(n[1] - p[1]); dz = n[0] - p[0]; l = Math.hypot(dx, dz) || 1; }
        if (q < 4.6) { x = p[0] + dx / l * 4.7; z = p[1] + dz / l * 4.7; }
        face = Math.atan2(-dx, -dz); // naar de weg toe
      }
    }
    // kompashoek (met de klok mee vanaf noord) naar draaiing om y; het object kijkt dan die richting uit
    const rot = kind === 'sign' && o.dir != null ? Math.PI - o.dir * Math.PI / 180 : face != null ? face : o.dir != null ? Math.PI - o.dir * Math.PI / 180 : 0;
    add(kind === 'sign' ? 'sign:' + o.v : kind, x, z, rot);
  }
  const inst = (geo, mat, items, cast = true) => {
    const m = new THREE.InstancedMesh(geo, mat, items.length), d = new THREE.Object3D();
    items.forEach(([x, y, z, r], i) => { d.position.set(x, y, z); d.rotation.set(0, r, 0); d.updateMatrix(); m.setMatrixAt(i, d.matrix); });
    m.castShadow = cast; m.receiveShadow = true; g.add(m);
  };
  for (const [k, it] of by) {
    if (k === 'light') { inst(G.pole6, dark, it); inst(G.arm, dark, it); inst(G.head, lampHeadMat, it); }
    else if (k === 'tlight') { inst(G.pole3, dark, it); inst(G.tlBox, M.black, it); }
    else if (k === 'bench') { inst(G.seat, M.wood, it); inst(G.back, M.wood, it); inst(G.legs, dark, it, false); }
    else if (k === 'bin') inst(G.bin, M.green, it);
    else if (k === 'hyd') inst(G.hyd, M.yellow, it);
    else if (k === 'upole') inst(G.upole, M.conc, it);
    else if (k === 'mail') { inst(G.post, dark, it); inst(G.box, M.red, it); }
    else if (k === 'rack') inst(G.rack, grey, it, false);
    else if (k === 'cab') inst(G.cab, M.conc, it);
    else if (k.startsWith('sign:')) { inst(G.signPole, grey, it); inst(G.panel, signMat(k.slice(5)), it); }
  }
  return g;
}
export function disposeObjects(g) { g.traverse(o => { if (o.isInstancedMesh) o.dispose(); }); }
