// Echte luchtfoto's over het eigen 3D-reliëf leggen.
// Vlaanderen: Digitaal Vlaanderen orthofoto zomer 2024 (40 cm). Frankrijk: IGN BD ORTHO.
// Een grove laag dekt de hele wereld, een scherpe laag laadt rond de renner.
import * as THREE from 'three';
import { world } from './world.js';
import { log } from './state.js';

const SRC = {
  vl: { url: (z, x, y) => `https://geo.api.vlaanderen.be/OMZ/wmts/1.0.0/omzrgb24vl/default/GoogleMapsVL/${z}/${y}/${x}.png`, near: 18, credit: 'Luchtfoto © Digitaal Vlaanderen (2024)' },
  ign: { url: (z, x, y) => `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&TILEMATRIXSET=PM&FORMAT=image/jpeg&TILEMATRIX=${z}&TILEROW=${y}&TILECOL=${x}`, near: 17, credit: 'Orthophoto © IGN' },
};
const KZ = 110574;
let S = null; // actieve sessie

const lon2t = (lon, z) => (lon + 180) / 360 * 2 ** z;
const lat2t = (lat, z) => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * 2 ** z;
const t2lon = (x, z) => x / 2 ** z * 360 - 180;
const t2lat = (y, z) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) * 180 / Math.PI;

export function startOrtho(r, d, onFail) {
  stopOrtho();
  const src = SRC[d.ortho || 'vl'], o = d.o || [50.8166, 5.1866], th = r.th; if (!src || !th) return null;
  const KX = 111320 * Math.cos(o[0] * Math.PI / 180);
  const toLocal = (lon, lat) => [(lon - o[1]) * KX, -(lat - o[0]) * KZ];
  const toLL = (x, z) => [x / KX + o[1], -z / KZ + o[0]];
  const group = new THREE.Group(); world.add(group);
  const loader = new THREE.TextureLoader(); loader.setCrossOrigin('anonymous');
  S = { d, src, group, toLL, near: new Map(), queue: [], busy: 0, fails: 0, ok: 0, onFail, alive: true, lastT: 0 };
  const s = S;
  s.patch = (z, tx, ty, seg, lift, order) => {
    const v = [], uv = [], idx = [];
    for (let j = 0; j <= seg; j++) for (let i = 0; i <= seg; i++) {
      const [x, zz] = toLocal(t2lon(tx + i / seg, z), t2lat(ty + j / seg, z));
      let y = th(x, zz) + lift; if (r.nearest) { const [q, bi] = r.nearest(x, zz, 9); if (bi >= 0 && q < 9) y = Math.min(y, r.h[bi] - .22); }
      v.push(x, y, zz); uv.push(i / seg, 1 - j / seg);
    }
    for (let j = 0; j < seg; j++) for (let i = 0; i < seg; i++) { const a = j * (seg + 1) + i, b = a + 1, c = a + seg + 1, e = c + 1; idx.push(a, c, b, b, c, e); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: 0xf2f2f2, polygonOffset: order > 1, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
    m.receiveShadow = true; m.visible = false; m.renderOrder = order; return m;
  };
  s.load = (z, tx, ty, m) => new Promise(res => {
    s.busy++;
    loader.load(src.url(z, tx, ty), tex => {
      s.busy--; if (!s.alive) { tex.dispose(); return res(); }
      tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; m.material.map = tex; m.material.needsUpdate = true; m.visible = true; s.ok++; res();
    }, undefined, () => {
      s.busy--; s.fails++;
      if (s.fails === 6 && !s.ok) { log('Luchtfoto\'s laden niet'); if (s.onFail) s.onFail(); }
      res();
    });
  });
  // grove laag over het hele raster
  const G = d.grid, [lw, ln] = toLL(G.x0, G.z0), [le, ls] = toLL(G.x0 + G.nx * G.s, G.z0 + G.nz * G.s);
  let zc = 16; while (zc > 12 && (Math.floor(lon2t(le, zc)) - Math.floor(lon2t(lw, zc)) + 1) * (Math.floor(lat2t(ls, zc)) - Math.floor(lat2t(ln, zc)) + 1) > 140) zc--;
  for (let ty = Math.floor(lat2t(ln, zc)); ty <= Math.floor(lat2t(ls, zc)); ty++) for (let tx = Math.floor(lon2t(lw, zc)); tx <= Math.floor(lon2t(le, zc)); tx++) {
    const m = s.patch(zc, tx, ty, Math.min(36, Math.max(6, Math.round(40075e3 * Math.cos(o[0] * Math.PI / 180) / 2 ** zc / (G.s / 2)))), .03, 1);
    group.add(m); s.queue.push([zc, tx, ty, m]);
  }
  s.zc = zc; s.credit = src.credit;
  pump(s);
  return s;
}

function pump(s) {
  while (s.alive && s.busy < 6 && s.queue.length) { const [z, x, y, m] = s.queue.shift(); s.load(z, x, y, m).then(() => pump(s)); }
}

// scherpe tegels rond de renner (aanroepen per frame; werkt hooguit 2× per seconde)
export function updateOrtho(pos, now) {
  const s = S, d = s && s.d; if (!s || !s.alive || now - s.lastT < 500) return; s.lastT = now;
  if (s.fails > 5 && !s.ok) return;
  const z = s.src.near, [lon, lat] = s.toLL(pos.x, pos.z), cx = lon2t(lon, z), cy = lat2t(lat, z);
  const tileM = 40075e3 * Math.cos(lat * Math.PI / 180) / 2 ** z, R = Math.max(1, Math.ceil(260 / tileM));
  const want = new Set();
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
    const tx = Math.floor(cx) + dx, ty = Math.floor(cy) + dy; if (Math.hypot(tx + .5 - cx, ty + .5 - cy) > R + .3) continue;
    const k = tx + ',' + ty; want.add(k);
    if (!s.near.has(k)) { const m = s.patch(z, tx, ty, Math.max(10, Math.ceil(40075e3 * Math.cos(lat * Math.PI / 180) / 2 ** z / Math.min(14, d.grid.s / 2))), .06, 2); s.group.add(m); s.near.set(k, m); s.queue.unshift([z, tx, ty, m]); }
  }
  // tegels die ver weg liggen weer vrijgeven
  if (s.near.size > want.size + 40) for (const [k, m] of s.near) if (!want.has(k)) { s.group.remove(m); m.geometry.dispose(); if (m.material.map) m.material.map.dispose(); m.material.dispose(); s.near.delete(k); if (s.near.size <= want.size + 20) break; }
  s.queue.sort((a, b) => b[0] - a[0]); // scherpe tegels eerst
  pump(s);
}

export function stopOrtho() {
  if (!S) return; S.alive = false;
  S.group.traverse(o => { if (o.isMesh) { o.geometry.dispose(); if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });
  if (S.group.parent) S.group.parent.remove(S.group);
  S = null;
}
export const orthoCredit = () => (S && S.ok ? ' · ' + S.credit : '');
