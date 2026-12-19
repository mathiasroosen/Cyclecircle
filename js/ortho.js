// Echte luchtfoto's over het eigen 3D-reliëf leggen.
// Vlaanderen: Digitaal Vlaanderen orthofoto zomer 2024 (40 cm). Frankrijk: IGN BD ORTHO. Zuid-Tirol: orthofoto 2023 (20 cm).
// Een grove laag dekt de hele wereld, een scherpe laag laadt rond de renner.
import * as THREE from 'three';
import { world } from './world.js';
import { log } from './state.js';

const SRC = {
  vl: { url: (z, x, y) => `https://geo.api.vlaanderen.be/OMZ/wmts/1.0.0/omzrgb24vl/default/GoogleMapsVL/${z}/${y}/${x}.png`, near: 18, credit: 'Luchtfoto © Digitaal Vlaanderen (2024)' },
  bz: { url: (z, x, y) => `https://geoservices.buergernetz.bz.it/mapproxy/service?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=p_bz-Orthoimagery:Aerial-2023-RGB&STYLE=default&TILEMATRIXSET=EPSG_3857&TILEMATRIX=${z}&TILEROW=${y}&TILECOL=${x}&FORMAT=image/png`, near: 18, credit: 'Luchtfoto © Provincie Bozen-Südtirol 2023 (CC BY 4.0)' },
  ign: { url: (z, x, y) => `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&TILEMATRIXSET=PM&FORMAT=image/jpeg&TILEMATRIX=${z}&TILEROW=${y}&TILECOL=${x}`, near: 17, credit: 'Orthophoto © IGN' },
};
const KZ = 110574;
// Bergen: fijne korrel over de luchtfoto (steen, gras) zodat hij dichtbij niet wazig oogt; kleiner dan een pixel van de foto
const grain = sh => {
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWq;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWq = (modelMatrix * vec4(position, 1.)).xyz;');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
    varying vec3 vWq;
    float gh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float gn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(gh(i), gh(i + vec2(1, 0)), f.x), mix(gh(i + vec2(0, 1)), gh(i + vec2(1, 1)), f.x), f.y); }`)
    .replace('#include <map_fragment>', `#include <map_fragment>
    { float d = length(vWq - cameraPosition), k = 1. - smoothstep(30., 220., d);
      float n = gn(vWq.xz * 2.3) * .5 + gn(vWq.xz * 7.1) * .3 + gn(vWq.xz * .6) * .2;
      vec3 nn = normalize(cross(dFdx(vWq), dFdy(vWq))); float steep = 1. - abs(nn.y);
      diffuseColor.rgb *= mix(1., .6 + .8 * n, k * (.6 + .4 * steep));
      // steile wanden (> ~60°): een luchtfoto is daar uitgerekt, dus rotsstructuur met de kleur van de foto
      vec3 an = abs(nn); vec2 pp = an.x > an.z ? vWq.zy : vWq.xy;
      float rk = gn(pp * .35) * .5 + gn(pp * 1.3) * .3 + gn(pp * 4.1) * .2, cr = 1. - smoothstep(.0, .06, abs(gn(pp * .55 + 3.) - .5));
      float lum = dot(diffuseColor.rgb, vec3(.33)); vec3 rockC = mix(vec3(.4, .385, .36), vec3(.7, .68, .64), rk) * (1. - .4 * cr) * (.55 + .9 * lum);
      diffuseColor.rgb = mix(diffuseColor.rgb, rockC, smoothstep(.5, .72, steep) * .8); }`);
};
const orthoMat = (o, alp) => { const m = new THREE.MeshLambertMaterial(o); if (alp) { m.onBeforeCompile = grain; m.customProgramCacheKey = () => 'grain'; } return m; };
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
    const m = new THREE.Mesh(g, orthoMat({ color: 0xf2f2f2, polygonOffset: order > 1, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }, !!s.nearLift));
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
  // bergwerelden met een fijne gang en een grof panorama: lagen die het reliëf volgen
  if (r.farTh && r.fineOk) { alpLayers(s, r, d, toLocal, toLL, o); s.credit = src.credit; pump(s); return s; }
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

// Patch op een eigen hoogtefunctie, met alleen de cellen waar keep() waar is
function gridPatch(z, tx, ty, seg, hAt, keep, toLocal, order) {
  const v = [], uv = [], idx = [], xs = [];
  for (let j = 0; j <= seg; j++) for (let i = 0; i <= seg; i++) {
    const [x, zz] = toLocal(t2lon(tx + i / seg, z), t2lat(ty + j / seg, z)); v.push(x, hAt(x, zz), zz); uv.push(i / seg, 1 - j / seg); xs.push(x, zz);
  }
  for (let j = 0; j < seg; j++) for (let i = 0; i < seg; i++) {
    const a = j * (seg + 1) + i, b = a + 1, c = a + seg + 1, e = c + 1;
    if (keep(xs[2 * a], xs[2 * a + 1], xs[2 * e], xs[2 * e + 1])) idx.push(a, c, b, b, c, e);
  }
  if (!idx.length) return null;
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, orthoMat({ color: 0xf2f2f2, polygonOffset: true, polygonOffsetFactor: -1 - order, polygonOffsetUnits: -1 - order }, false));
  m.receiveShadow = true; m.visible = false; m.renderOrder = order; return m;
}
// Bergen: grof panorama (z13) op het grove raster buiten de gang, scherpere laag (z15) op het fijne raster in de gang
function alpLayers(s, r, d, toLocal, toLL, o) {
  const G = d.grid, F = d.far, cosl = Math.cos(o[0] * Math.PI / 180);
  const road = (x, z, y) => { const [q, bi] = r.nearest(x, z, 9); return bi >= 0 && q < 9 ? Math.min(y, r.h[bi] - .22) : y; };
  const allFine = (x0, z0, x1, z1) => r.fineOk(x0, z0) && r.fineOk(x1, z1) && r.fineOk(x0, z1) && r.fineOk(x1, z0) && r.fineOk((x0 + x1) / 2, (z0 + z1) / 2);
  const layer = (z, x0, z0, x1, z1, step, hAt, keep, order) => {
    const [lw, ln] = toLL(x0, z0), [le, ls] = toLL(x1, z1), seg = Math.max(4, Math.ceil(40075e3 * cosl / 2 ** z / step)), list = [];
    for (let ty = Math.floor(lat2t(ln, z)); ty <= Math.floor(lat2t(ls, z)); ty++) for (let tx = Math.floor(lon2t(lw, z)); tx <= Math.floor(lon2t(le, z)); tx++) {
      const m = gridPatch(z, tx, ty, seg, hAt, keep, toLocal, order); if (m) { s.group.add(m); list.push([z, tx, ty, m]); }
    }
    return list;
  };
  const far = layer(13, F.x0, F.z0, F.x0 + (F.nx - 1) * F.s, F.z0 + (F.nz - 1) * F.s, F.s, (x, z) => r.farTh(x, z) - 2.2, (x0, z0, x1, z1) => !allFine(x0, z0, x1, z1), 1);
  // scherpere laag precies op de hoekpunten van het fijne terreinnet (dan steekt het terrein nergens door de foto)
  const mid = [], Z = 15, cells = new Map();
  for (let j = 0; j < G.nz - 1; j++) for (let i = 0; i < G.nx - 1; i++) {
    const x = G.x0 + (i + .5) * G.s, z = G.z0 + (j + .5) * G.s;
    if (!r.fineOk(x - G.s / 2, z - G.s / 2) || !r.fineOk(x + G.s / 2, z - G.s / 2) || !r.fineOk(x - G.s / 2, z + G.s / 2) || !r.fineOk(x + G.s / 2, z + G.s / 2)) continue;
    const [lon, lat] = toLL(x, z), k = Math.floor(lon2t(lon, Z)) + ',' + Math.floor(lat2t(lat, Z));
    (cells.get(k) || cells.set(k, []).get(k)).push(j * G.nx + i);
  }
  for (const [k, list] of cells) {
    const [tx, ty] = k.split(',').map(Number), v = [], uv = [], idx = [], vid = new Map();
    const vert = n => {
      if (vid.has(n)) return vid.get(n);
      const i = n % G.nx, j = (n - i) / G.nx, x = G.x0 + i * G.s, z = G.z0 + j * G.s, [lon, lat] = toLL(x, z);
      v.push(x, road(x, z, r.th(x, z) + .1), z); uv.push(lon2t(lon, Z) - tx, 1 - (lat2t(lat, Z) - ty)); vid.set(n, v.length / 3 - 1); return v.length / 3 - 1;
    };
    for (const n of list) { const a = vert(n), b = vert(n + 1), c = vert(n + G.nx), e = vert(n + G.nx + 1); idx.push(a, c, b, b, c, e); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, orthoMat({ color: 0xf2f2f2, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }, true));
    m.receiveShadow = true; m.visible = false; m.renderOrder = 1; s.group.add(m); mid.push([Z, tx, ty, m]);
  }
  // eerst wat dicht bij de start ligt
  const p0 = r.pts[0], dd = e => { const p = e[3].geometry.boundingSphere || (e[3].geometry.computeBoundingSphere(), e[3].geometry.boundingSphere); return Math.hypot(p.center.x - p0[0], p.center.z - p0[1]); };
  s.queue.push(...mid.sort((a, b) => dd(a) - dd(b)), ...far);
  s.zc = 15; s.nearLift = .18;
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
    if (!s.near.has(k)) { const m = s.patch(z, tx, ty, Math.max(10, Math.ceil(40075e3 * Math.cos(lat * Math.PI / 180) / 2 ** z / Math.min(14, d.grid.s / 2))), s.nearLift || .06, 2); s.group.add(m); s.near.set(k, m); s.queue.unshift([z, tx, ty, m]); }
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
export const orthoName = o => (SRC[o || 'vl'] || {}).credit || '';
export const orthoCredit = () => (S && S.ok ? ' · ' + S.credit : '');
