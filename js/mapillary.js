// Echte gevelfoto's uit Mapillary (CC BY-SA) op de eigen 3D-gebouwen.
// De tablet haalt rond de renner straatbeelden op en projecteert ze als een diaprojector
// vanuit de echte camerapositie op de gevels aan de straat. Waar geen goede foto is,
// blijft de verzonnen gevel staan.
// Conventie (zoals MapillaryJS): computed_rotation is een hoek-as-vector R met
// x_camera = R · (x_ENU − C); camera: x rechts, y omlaag, z vooruit.
import * as THREE from 'three';
import { world, sun, hemi } from './world.js';
import { log } from './state.js';
import { kindOf, buildObjects, disposeObjects } from './mlyobjects.js';

const API = 'https://graph.mapillary.com/images';
const FIELDS = 'id,computed_geometry,geometry,computed_rotation,computed_compass_angle,compass_angle,camera_type,camera_parameters,captured_at,exif_orientation,thumb_1024_url,thumb_2048_url,width,height';
const KZ = 110574, CELL = 110, CAM_H = 2.2;
let S = null;

const VERT = `
varying vec3 vW;
#include <fog_pars_vertex>
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz;
  vec4 mvPosition = viewMatrix * wp; gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const FRAG = `
uniform sampler2D map; uniform vec3 C; uniform mat3 M; uniform float focal, k1, k2, sx, sy, pano, light;
varying vec3 vW;
#include <fog_pars_fragment>
void main() {
  vec3 d = M * (vW - C); float u, v;
  if (pano > .5) {
    u = atan(d.x, d.z) / 6.2831853 + .5; v = .5 + atan(d.y, length(d.xz)) / 3.1415927;
  } else {
    if (d.z < .2) discard;
    float x = d.x / d.z, y = d.y / d.z, r2 = x * x + y * y, k = 1. + k1 * r2 + k2 * r2 * r2;
    u = sx * focal * k * x + .5; v = sy * focal * k * y + .5;
  }
  if (u < 0. || u > 1. || v < 0. || v > 1.) discard;
  vec4 t = texture2D(map, vec2(u, 1. - v));
  // lucht boven het dak hoort niet op de muur: lichtblauw/wit in de bovenste helft weglaten
  float lum = dot(t.rgb, vec3(.3, .59, .11));
  if (v < .55 && lum > .62 && t.b >= t.r - .02 && (t.b - t.r) < .35) discard;
  float e = pano > .5 ? smoothstep(0., .03, v) * smoothstep(1., .97, v) : smoothstep(0., .05, u) * smoothstep(1., .95, u) * smoothstep(0., .04, v) * smoothstep(1., .96, v);
  gl_FragColor = vec4(t.rgb * light, e);
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

// hoek-as-vector naar rotatiematrix (rijen)
function rotM(r) {
  const th = Math.hypot(r[0], r[1], r[2]); if (th < 1e-9) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const x = r[0] / th, y = r[1] / th, z = r[2] / th, c = Math.cos(th), s = Math.sin(th), t = 1 - c;
  return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
}
// rotatie uit kompashoek (horizontaal kijkend): zelfde als MapillaryJS rotationFromCompass bij oriëntatie 1
function compassM(deg) {
  const a = deg * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
  return [ca, -sa, 0, 0, 0, -1, sa, ca, 0]; // rij0 rechts, rij1 omlaag, rij2 vooruit (in ENU)
}

export function startMly(r, d, token, opt = {}) {
  stopMly();
  if (!token || !r.walls || (!r.walls.length && !opt.objects)) return null;
  const o = d.o || [50.8166, 5.1866], KX = 111320 * Math.cos(o[0] * Math.PI / 180);
  const toLocal = (lon, lat) => [(lon - o[1]) * KX, -(lat - o[0]) * KZ];
  const toLL = (x, z) => [x / KX + o[1], -z / KZ + o[0]];
  // gevels per vak
  const cells = new Map();
  for (const w of r.walls) {
    const k = Math.floor((w.a[0] + w.e[0]) / 2 / CELL) + ',' + Math.floor((w.a[1] + w.e[1]) / 2 / CELL);
    if (!cells.has(k)) cells.set(k, { k, walls: [], state: 0, imgs: null, group: null, tex: [] }); cells.get(k).walls.push(w);
  }
  // ook vakken langs de route zonder gevels (borden en palen buiten de bebouwing)
  if (opt.objects && r.pts) for (let i = 0; i < r.pts.length; i += 5) {
    const k = Math.floor(r.pts[i][0] / CELL) + ',' + Math.floor(r.pts[i][1] / CELL);
    if (!cells.has(k)) cells.set(k, { k, walls: [], state: 0, imgs: null, group: null, tex: [] });
  }
  for (const c of cells.values()) { const [i, j] = c.k.split(',').map(Number); c.cx = (i + .5) * CELL; c.cz = (j + .5) * CELL; }
  const group = new THREE.Group(); world.add(group);
  const loader = new THREE.TextureLoader(); loader.setCrossOrigin('anonymous');
  S = { r, token, toLocal, toLL, cells, group, loader, alive: true, lastT: 0, busy: 0, fails: 0, ok: 0, shown: 0, onFail: opt.onFail, radius: opt.radius || 200, objects: !!opt.objects, facades: opt.facades !== false, maxTex: opt.maxTex || 30, nTex: 0, pano: opt.pano !== false };
  log('Gevelfoto\'s: ' + r.walls.length + ' straatgevels in ' + cells.size + ' vakken');
  return S;
}

async function fetchCell(s, c) {
  c.state = 1; s.busy++;
  const pad = 30, [w, n] = s.toLL(c.cx - CELL / 2 - pad, c.cz - CELL / 2 - pad), [e, so] = s.toLL(c.cx + CELL / 2 + pad, c.cz + CELL / 2 + pad);
  const bb = `${w.toFixed(6)},${so.toFixed(6)},${e.toFixed(6)},${n.toFixed(6)}`;
  const url = s.facades && c.walls.length ? `${API}?access_token=${encodeURIComponent(s.token)}&fields=${FIELDS}&bbox=${bb}&limit=800` : null;
  try {
    let js = { data: [] };
    if (url) { const res = await fetch(url); if (!res.ok) throw new Error('HTTP ' + res.status); js = await res.json(); }
    if (!s.alive) return;
    c.imgs = s.facades ? (js.data || []).map(im => prepImage(s, im)).filter(Boolean) : []; c.state = 2; s.ok++;
    if (s.objects) c.objs = await fetchObjects(s, bb);
    assign(s, c);
  } catch (e) {
    c.state = 0; c.retry = performance.now() + 15000; s.fails++;
    if (s.fails === 4 && !s.ok) { log('Mapillary: ' + e.message); if (s.onFail) s.onFail(e.message); }
  } finally { s.busy--; }
}

// kaartobjecten (punten en verkeersborden) in het vak; alleen wat we kunnen tekenen
async function fetchObjects(s, bb) {
  const seen = new Set(), out = [];
  for (const extra of ['', '&object_values=regulatory--*,warning--*,information--*,complementary--*']) {
    try {
      const res = await fetch(`https://graph.mapillary.com/map_features?access_token=${encodeURIComponent(s.token)}&fields=id,object_value,object_type,geometry,aligned_direction&bbox=${bb}&limit=1500${extra}`);
      if (!res.ok) continue; const js = await res.json();
      for (const o of (js.data || [])) {
        if (seen.has(o.id) || !o.geometry) continue; seen.add(o.id);
        const kind = kindOf(o.object_value || ''); if (!kind) continue;
        out.push({ v: o.object_value, kind, dir: o.aligned_direction, xz: s.toLocal(o.geometry.coordinates[0], o.geometry.coordinates[1]) });
      }
    } catch (e) { }
  }
  return out;
}

function prepImage(s, im) {
  const g = (im.computed_geometry || im.geometry); if (!g) return null;
  const type = im.camera_type || 'perspective', pano = /spherical|equirect/.test(type);
  if (!pano && type !== 'perspective') return null; // fisheye laten we weg
  if (pano && !s.pano) return null;
  if (im.exif_orientation && im.exif_orientation !== 1) return null;
  const url = pano ? (im.thumb_2048_url || im.thumb_1024_url) : (im.thumb_1024_url || im.thumb_2048_url); if (!url) return null;
  const [x, z] = s.toLocal(g.coordinates[0], g.coordinates[1]);
  const comp = im.computed_compass_angle ?? im.compass_angle;
  let R = null;
  if (im.computed_rotation) {
    R = rotM(im.computed_rotation);
    // controle: kijkrichting moet ongeveer de kompashoek zijn, anders kompas gebruiken
    if (comp != null && !pano) { const fe = R[6], fn = R[7], hd = Math.atan2(fe, fn) * 180 / Math.PI, df = Math.abs(((hd - comp) % 360 + 540) % 360 - 180); if (df > 25 || Math.abs(R[8]) > .45) R = null; }
  }
  if (!R) { if (comp == null) return null; R = compassM(comp); }
  // lokaal (x oost, y op, z zuid) -> ENU (x, -z, y), dan R
  const M = [R[0], R[2], -R[1], R[3], R[5], -R[4], R[6], R[8], -R[7]];
  const cp = im.camera_parameters || [], W = im.width || 4, H = im.height || 3, mx = Math.max(W, H);
  const y = (s.r.groundAt ? s.r.groundAt(x, z) : s.r.th(x, z)) + CAM_H;
  const yrs = im.captured_at ? (Date.now() - im.captured_at) / 3.15e10 : 8;
  return { id: im.id, url, x, y, z, M, pano, f: cp[0] || .85, k1: cp[1] || 0, k2: cp[2] || 0, sx: mx / W, sy: mx / H, age: yrs };
}

// projecteer een punt; geeft [u, v] of null
function proj(im, px, py, pz) {
  const dx = px - im.x, dy = py - im.y, dz = pz - im.z, M = im.M;
  const X = M[0] * dx + M[1] * dy + M[2] * dz, Y = M[3] * dx + M[4] * dy + M[5] * dz, Z = M[6] * dx + M[7] * dy + M[8] * dz;
  if (im.pano) return [Math.atan2(X, Z) / 6.2831853 + .5, .5 + Math.atan2(Y, Math.hypot(X, Z)) / Math.PI];
  if (Z < .2) return null;
  const x = X / Z, y = Y / Z, r2 = x * x + y * y, k = 1 + im.k1 * r2 + im.k2 * r2 * r2;
  return [im.sx * im.f * k * x + .5, im.sy * im.f * k * y + .5];
}
const segX = (ax, az, bx, bz, cx, cz, dx, dz) => { // snijden twee lijnstukken?
  const d = (bx - ax) * (dz - cz) - (bz - az) * (dx - cx); if (Math.abs(d) < 1e-9) return false;
  const t = ((cx - ax) * (dz - cz) - (cz - az) * (dx - cx)) / d, u = ((cx - ax) * (bz - az) - (cz - az) * (bx - ax)) / d;
  return t > .02 && t < .98 && u > 0 && u < 1;
};

function scoreWall(im, w, walls) {
  const mx = (w.a[0] + w.e[0]) / 2, mz = (w.a[1] + w.e[1]) / 2, vx = mx - im.x, vz = mz - im.z, dist = Math.hypot(vx, vz);
  if (dist < 3 || dist > 34) return 0;
  const facing = -(vx * w.nx + vz * w.nz) / dist; if (facing < .25) return 0;
  const top = Math.min(w.y1, w.g + 11), bot = w.g + .3; let inn = 0;
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    const t = (i + .5) / 3, px = w.a[0] + (w.e[0] - w.a[0]) * t, pz = w.a[1] + (w.e[1] - w.a[1]) * t, py = bot + (top - bot) * (j + .5) / 3;
    const p = proj(im, px, py, pz); if (p && p[0] > 0 && p[0] < 1 && p[1] > 0 && p[1] < 1) inn++;
  }
  if (inn < 5) return 0;
  return inn / 9 * Math.pow(facing, .8) / (1 + dist / 12) * (im.pano ? 1.05 : 1) * (im.age > 9 ? .75 : im.age > 5 ? .9 : 1);
}
function blocked(im, w, walls) {
  const mx = (w.a[0] + w.e[0]) / 2 + w.nx * .2, mz = (w.a[1] + w.e[1]) / 2 + w.nz * .2;
  for (const o of walls) if (o !== w && segX(im.x, im.z, mx, mz, o.a[0], o.a[1], o.e[0], o.e[1])) return true;
  return false;
}

function assign(s, c) {
  const imgs = c.imgs, walls = c.walls; c.by = new Map(); if (!imgs.length || !walls.length) { c.state = 3; return; }
  const cand = walls.map(w => {
    const l = []; for (const im of imgs) { const sc = scoreWall(im, w); if (sc > .06) l.push([sc, im]); }
    l.sort((a, b) => b[0] - a[0]); const ok = []; for (const it of l) { if (!blocked(it[1], w, walls)) ok.push(it); if (ok.length >= 4) break; }
    return ok;
  });
  // liefst weinig verschillende foto's per vak (minder geheugen): hergebruik een foto die al veel gevels dekt
  const use = new Map(); for (const l of cand) if (l[0]) use.set(l[0][1], (use.get(l[0][1]) || 0) + 1);
  const keep = new Set([...use.entries()].sort((a, b) => b[1] - a[1]).slice(0, 7).map(e => e[0]));
  const by = new Map();
  walls.forEach((w, i) => {
    const l = cand[i]; if (!l.length) return; let pick = null;
    for (const [sc, im] of l) if (keep.has(im) && sc >= l[0][0] * .7) { pick = im; break; }
    if (!pick) return; (by.get(pick) || by.set(pick, []).get(pick)).push(w);
  });
  c.by = by; c.state = 3;
}

function buildCell(s, c) {
  c.group = new THREE.Group(); s.group.add(c.group); c.state = 4;
  if (c.objs && c.objs.length) { const ground = s.r.groundAt || s.r.th; c.objGroup = buildObjects(c.objs, ground, s.r.pts ? s.r : null); c.group.add(c.objGroup); }
  for (const [im, walls] of c.by) {
    const v = [], idx = []; let n = 0;
    for (const w of walls) {
      const ox = w.nx * .06, oz = w.nz * .06, y0 = w.g - .4, y1 = w.y1;
      v.push(w.a[0] + ox, y0, w.a[1] + oz, w.e[0] + ox, y0, w.e[1] + oz, w.e[0] + ox, y1, w.e[1] + oz, w.a[0] + ox, y1, w.a[1] + oz);
      idx.push(n, n + 1, n + 2, n, n + 2, n + 3); n += 4;
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setIndex(idx);
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, fog: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { map: { value: null }, C: { value: new THREE.Vector3(im.x, im.y, im.z) }, M: { value: new THREE.Matrix3() }, focal: { value: im.f }, k1: { value: im.k1 }, k2: { value: im.k2 }, sx: { value: im.sx }, sy: { value: im.sy }, pano: { value: im.pano ? 1 : 0 }, light: { value: 1 } }]),
    });
    mat.uniforms.M.value.set(...im.M);
    const m = new THREE.Mesh(g, mat); m.visible = false; m.renderOrder = 2; c.group.add(m);
    s.busy++; s.nTex++;
    s.loader.load(im.url, tex => {
      s.busy--; if (!s.alive || !c.group) { tex.dispose(); return; }
      tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; mat.uniforms.map.value = tex; m.visible = true; c.tex.push(tex);
      if (!s.shown++) log('Gevelfoto\'s: eerste Mapillary-foto staat op de gevels');
    }, undefined, () => { s.busy--; s.nTex--; });
  }
}

function dropCell(s, c) {
  if (!c.group) return;
  if (c.objGroup) { c.group.remove(c.objGroup); disposeObjects(c.objGroup); c.objGroup = null; }
  c.group.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
  for (const t of c.tex) t.dispose(); s.nTex -= c.by ? c.by.size : 0; c.tex = [];
  s.group.remove(c.group); c.group = null; c.state = 3;
}

// per frame aanroepen; werkt hooguit 2× per seconde
export function updateMly(pos, now) {
  const s = S; if (!s || !s.alive) return;
  // licht volgt dag/nacht
  const light = Math.min(1.05, .18 + sun.intensity / 2.6 * .5 + hemi.intensity / 1.6 * .4);
  for (const c of s.cells.values()) if (c.group) for (const m of c.group.children) if (m.material && m.material.uniforms) m.material.uniforms.light.value = light;
  if (now - s.lastT < 500) return; s.lastT = now;
  if (s.fails > 6 && !s.ok) return;
  const near = [...s.cells.values()].map(c => [Math.hypot(c.cx - pos.x, c.cz - pos.z), c]).sort((a, b) => a[0] - b[0]);
  for (const [dd, c] of near) {
    if (dd > s.radius + 140 && c.group) dropCell(s, c);
  }
  for (const [dd, c] of near) {
    if (dd > s.radius) break;
    if (c.state === 0 && s.busy < 4 && !(c.retry > now)) fetchCell(s, c);
    else if (c.state === 3 && ((c.by && c.by.size && s.nTex + c.by.size <= s.maxTex) || (!(c.by && c.by.size) && c.objs && c.objs.length)) && s.busy < 6) buildCell(s, c);
  }
}

export function stopMly() {
  if (!S) return; S.alive = false;
  for (const c of S.cells.values()) dropCell(S, c);
  if (S.group.parent) S.group.parent.remove(S.group);
  S = null;
}
export const mlyActive = () => !!(S && S.shown);
export const mlyStats = () => S ? { cells: S.cells.size, ok: S.ok, fails: S.fails, shown: S.shown, tex: S.nTex } : null;
