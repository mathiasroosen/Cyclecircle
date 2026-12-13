// 3D-wereld: renderer, lucht, licht, texturen, renner, verzonnen en echte wereld
import * as THREE from 'three';
import { noise2 } from './route.js';
import { cfg } from './state.js';

export const canvas = document.getElementById('scene');
export const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, cfg.quality === 'hoog' ? 1.75 : 1.25));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = cfg.quality !== 'laag';
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

export const scene = new THREE.Scene();
const HORIZON = new THREE.Color(0xcfe3ee);
scene.fog = new THREE.Fog(HORIZON, 180, 1400);
scene.background = HORIZON.clone();
export const cam = new THREE.PerspectiveCamera(58, 1, .3, 40000);

// Lucht: kleurverloop met zonnegloed
export const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { top: { value: new THREE.Color(0x2f7fd0) }, mid: { value: new THREE.Color(0x8ec3ea) }, hor: { value: HORIZON }, sun: { value: new THREE.Vector3(.45, .55, .7).normalize() } },
  vertexShader: 'varying vec3 vP;void main(){vP=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: `uniform vec3 top,mid,hor,sun;varying vec3 vP;
    void main(){float h=vP.y;vec3 c=mix(hor,mid,smoothstep(-.02,.18,h));c=mix(c,top,smoothstep(.18,.75,h));
    float s=max(dot(normalize(vP),sun),0.);c+=vec3(1.,.9,.7)*(pow(s,600.)*1.6+pow(s,12.)*.18);
    gl_FragColor=vec4(c,1.);}`,
});
export const sky = new THREE.Mesh(new THREE.SphereGeometry(18000, 32, 16), skyMat);
sky.renderOrder = -1; scene.add(sky);

// Licht
export const hemi = new THREE.HemisphereLight(0xdcecff, 0x5d6b45, 1.6);
scene.add(hemi);
export const sun = new THREE.DirectionalLight(0xfff0dc, 2.6);
sun.castShadow = true;
sun.shadow.mapSize.set(cfg.quality === 'hoog' ? 2048 : 1024, cfg.quality === 'hoog' ? 2048 : 1024);
Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 1, far: 600 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = .6;
scene.add(sun, sun.target);
export const SUN_DIR = new THREE.Vector3(.45, .55, .7).normalize();
export function followSun(p) {
  sun.position.set(p.x + SUN_DIR.x * 250, p.y + SUN_DIR.y * 250, p.z + SUN_DIR.z * 250);
  sun.target.position.set(p.x, p.y, p.z);
  sky.position.set(p.x, 0, p.z);
}

/* ---------- procedurele texturen ---------- */
function canvasTex(w, h, draw, repeat = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); draw(x, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy(); return t;
}
let seed = 1; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
function speckle(x, w, h, n, cols, s = 1.5) { for (let i = 0; i < n; i++) { x.fillStyle = cols[i % cols.length]; x.fillRect(rnd() * w, rnd() * h, s, s); } }

// Asfalt met witte middenstreep (1 tegel = 12 m lang, 7,2 m breed)
export const roadTex = canvasTex(128, 512, (x, w, h) => {
  x.fillStyle = '#4b4f54'; x.fillRect(0, 0, w, h);
  speckle(x, w, h, 7000, ['#55595e', '#42464b', '#5c6065', '#3d4146']);
  x.fillStyle = 'rgba(0,0,0,.12)'; x.fillRect(0, 0, 10, h); x.fillRect(w - 10, 0, 10, h);
  x.fillStyle = '#e9e9e4'; x.fillRect(w / 2 - 2, 0, 4, 140);
  x.fillStyle = 'rgba(233,233,228,.9)'; x.fillRect(12, 0, 3, h); x.fillRect(w - 15, 0, 3, h);
});
// Asfalt zonder lijnen (zijstraten)
export const roadTex2 = canvasTex(128, 128, (x, w, h) => { x.fillStyle = '#50545a'; x.fillRect(0, 0, w, h); speckle(x, w, h, 2500, ['#5a5e63', '#464a4f', '#3f4348']); });
// Stoeptegels
export const paveTex = canvasTex(128, 128, (x, w, h) => {
  x.fillStyle = '#b9b4aa'; x.fillRect(0, 0, w, h);
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const v = 175 + Math.floor(rnd() * 25); x.fillStyle = `rgb(${v},${v - 4},${v - 12})`; x.fillRect(i * 32 + 1, j * 32 + 1, 30, 30); }
  speckle(x, w, h, 900, ['rgba(0,0,0,.06)', 'rgba(255,255,255,.08)']);
});
// Grondtextuur (grijswaarden, kleur komt van vertexkleuren)
export const groundTex = canvasTex(256, 256, (x, w, h) => {
  x.fillStyle = '#d8d8d8'; x.fillRect(0, 0, w, h);
  speckle(x, w, h, 14000, ['#c4c4c4', '#e8e8e8', '#b8b8b8', '#f2f2f2', '#cfcfcf'], 2);
});
// Gevel: één raamtravee (3,2 m breed, 3,1 m hoog), wit getint door vertexkleur
const facadeDraw = (brick) => (x, w, h) => {
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, w, h);
  if (brick) { x.fillStyle = 'rgba(0,0,0,.07)'; for (let y = 0; y < h; y += 8) { x.fillRect(0, y, w, 1); for (let i = (y / 8) % 2 ? 0 : 12; i < w; i += 24) x.fillRect(i, y, 1, 8); } }
  speckle(x, w, h, 1500, ['rgba(0,0,0,.05)', 'rgba(255,255,255,.2)']);
  // raam
  const wx = w * .28, ww = w * .44, wy = h * .2, wh = h * .55;
  x.fillStyle = 'rgba(0,0,0,.18)'; x.fillRect(wx - 4, wy - 4, ww + 8, wh + 10);
  const g = x.createLinearGradient(0, wy, 0, wy + wh); g.addColorStop(0, '#5d7489'); g.addColorStop(1, '#22313f');
  x.fillStyle = g; x.fillRect(wx, wy, ww, wh);
  x.fillStyle = 'rgba(255,255,255,.18)'; x.beginPath(); x.moveTo(wx, wy + wh * .7); x.lineTo(wx + ww * .6, wy); x.lineTo(wx + ww, wy); x.lineTo(wx, wy + wh); x.fill();
  x.fillStyle = '#f4f1ea'; x.fillRect(wx + ww / 2 - 2, wy, 4, wh); x.fillRect(wx, wy + wh * .35, ww, 4);
  x.strokeStyle = '#f4f1ea'; x.lineWidth = 5; x.strokeRect(wx, wy, ww, wh);
  x.fillStyle = '#d9d4c8'; x.fillRect(wx - 8, wy + wh + 2, ww + 16, 7);
};
export const brickTex = canvasTex(128, 128, facadeDraw(true));
export const plasterTex = canvasTex(128, 128, facadeDraw(false));

// verlichte ramen voor de avond: 4×4 traveeën, willekeurig aan of uit
export const litTex = canvasTex(512, 512, (x, w, h) => {
  x.fillStyle = '#000'; x.fillRect(0, 0, w, h); const t = w / 4;
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    if (rnd() > .42) continue; const a = .55 + rnd() * .45, warm = rnd();
    x.fillStyle = warm < .7 ? `rgba(255,${190 + Math.round(rnd() * 40)},${110 + Math.round(rnd() * 50)},${a})` : `rgba(200,220,255,${a * .8})`;
    x.fillRect(i * t + t * .28, j * t + t * .2, t * .44, t * .55);
  }
});
litTex.repeat.set(.25, .25);
export const facadeMats = {
  brick: new THREE.MeshLambertMaterial({ vertexColors: true, map: brickTex, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: litTex, emissiveIntensity: 0 }),
  plaster: new THREE.MeshLambertMaterial({ vertexColors: true, map: plasterTex, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: litTex, emissiveIntensity: 0 }),
};
// gloed van straatlantaarns ('s avonds zichtbaar)
const glowTex = canvasTex(64, 64, (x, w) => { const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,236,190,1)'); g.addColorStop(.25, 'rgba(255,200,120,.55)'); g.addColorStop(1, 'rgba(255,170,80,0)'); x.fillStyle = g; x.fillRect(0, 0, w, w); }, false);
export const glowMat = new THREE.PointsMaterial({ map: glowTex, size: 5, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, color: 0xffffff });
glowMat.visible = false;
export const lampHeadMat = new THREE.MeshLambertMaterial({ color: 0x2c3238, emissive: 0xffd9a0, emissiveIntensity: 0 });
export const roofTex = canvasTex(128, 128, (x, w, h) => {
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 10) { x.fillStyle = 'rgba(0,0,0,.22)'; x.fillRect(0, y, w, 2); for (let i = (y / 10) % 2 ? 0 : 8; i < w; i += 16) x.fillRect(i, y, 1, 10); }
  speckle(x, w, h, 1200, ['rgba(0,0,0,.08)', 'rgba(255,255,255,.12)']);
});

/* ---------- wereld-groep ---------- */
export let world = new THREE.Group(); scene.add(world);
export function clearWorld() {
  scene.remove(world);
  world.traverse(o => { if (o.geometry) o.geometry.dispose(); });
  world = new THREE.Group(); scene.add(world);
  return world;
}

function ribbon(r, W, lift, tex, uScale = 12) {
  const v = [], uv = [], idx = [];
  for (let i = 0; i <= r.N; i++) {
    const p = r.pts[i % r.N], q = r.pts[(i + 1) % r.N], o = r.pts[(i - 1 + r.N) % r.N];
    const dx = q[0] - o[0], dz = q[1] - o[1], l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l, y = r.h[i % r.N] + lift;
    v.push(p[0] + nx * W, y, p[1] + nz * W, p[0] - nx * W, y, p[1] - nz * W);
    const u = r.s[i] / uScale; uv.push(0, u, 1, u);
    if (i < r.N) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: tex, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
  m.receiveShadow = true; return m;
}
// Stoep met boordsteen aan beide kanten van het parcours
function sidewalks(r, W, wide, lift, wideAt) {
  const v = [], uv = [], idx = []; let n = 0;
  for (const side of [1, -1]) {
    for (let i = 0; i <= r.N; i++) {
      const p = r.pts[i % r.N], q = r.pts[(i + 1) % r.N], o = r.pts[(i - 1 + r.N) % r.N];
      const dx = q[0] - o[0], dz = q[1] - o[1], l = Math.hypot(dx, dz) || 1, nx = -dz / l * side, nz = dx / l * side, y = r.h[i % r.N] + lift;
      const u = r.s[i] / 2.5; const wd = wideAt ? wideAt(i % r.N) : wide;
      // kant (verticaal), bovenkant binnen, bovenkant buiten
      const yc = wd > .1 ? y : y - .15; v.push(p[0] + nx * W, y - .15, p[1] + nz * W, p[0] + nx * W, yc, p[1] + nz * W, p[0] + nx * (W + wd), yc, p[1] + nz * (W + wd));
      uv.push(u, 0, u, .06, u, wd / 2.5);
      if (i < r.N) { const a = n; const s = side > 0; const t = (x, y, z) => s ? idx.push(x, y, z) : idx.push(x, z, y); t(a, a + 3, a + 1); t(a + 1, a + 3, a + 4); t(a + 1, a + 4, a + 2); t(a + 2, a + 4, a + 5); }
      n += 3;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: paveTex, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  m.receiveShadow = true; return m;
}

// Bomen (stam + twee kruinen) als instanced meshes
function treeSet(max) {
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(.18, .3, 3, 6), new THREE.MeshLambertMaterial({ color: 0x5e4630 }), max);
  const c1 = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(2.3, 1), new THREE.MeshLambertMaterial({ color: 0x3f7a35, flatShading: true }), max);
  const c2 = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1.7, 1), new THREE.MeshLambertMaterial({ color: 0x58933f, flatShading: true }), max);
  for (const m of [trunk, c1, c2]) { m.castShadow = true; m.receiveShadow = true; m.count = 0; }
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3(), E = new THREE.Euler();
  const col = new THREE.Color();
  return {
    meshes: [trunk, c1, c2],
    add(x, y, z, s) {
      const k = trunk.count; if (k >= max) return;
      E.set(0, rnd() * 6.28, 0); Q.setFromEuler(E);
      S.set(s, s, s); P.set(x, y + 1.5 * s, z); M.compose(P, Q, S); trunk.setMatrixAt(k, M);
      S.set(s * (1 + rnd() * .25), s * (.9 + rnd() * .3), s * (1 + rnd() * .25)); P.set(x, y + 4.2 * s, z); M.compose(P, Q, S); c1.setMatrixAt(k, M);
      S.set(s, s, s); P.set(x + (rnd() - .5) * 1.4 * s, y + 5.6 * s, z + (rnd() - .5) * 1.4 * s); M.compose(P, Q, S); c2.setMatrixAt(k, M);
      col.setHSL(.27 + rnd() * .06, .45, .32 + rnd() * .1); c1.setColorAt(k, col); col.offsetHSL(0, 0, .06); c2.setColorAt(k, col);
      trunk.count = c1.count = c2.count = k + 1;
    },
  };
}
function lamps(max) {
  const pole = new THREE.InstancedMesh(new THREE.CylinderGeometry(.07, .1, 6, 6), new THREE.MeshLambertMaterial({ color: 0x2c3238 }), max);
  const head = new THREE.InstancedMesh(new THREE.BoxGeometry(.35, .14, 1.1), lampHeadMat, max);
  pole.castShadow = head.castShadow = true; pole.count = head.count = 0;
  const gp = new Float32Array(max * 3), glowG = new THREE.BufferGeometry(); glowG.setAttribute('position', new THREE.BufferAttribute(gp, 3)); glowG.setDrawRange(0, 0);
  const glow = new THREE.Points(glowG, glowMat); glow.frustumCulled = false; glow.renderOrder = 3;
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(1, 1, 1), P = new THREE.Vector3(), E = new THREE.Euler();
  return {
    meshes: [pole, head, glow],
    add(x, y, z, yaw) {
      const k = pole.count; if (k >= max) return;
      E.set(0, yaw, 0); Q.setFromEuler(E); P.set(x, y + 3, z); M.compose(P, Q, S); pole.setMatrixAt(k, M);
      P.set(x + Math.sin(yaw) * .5, y + 6, z + Math.cos(yaw) * .5); M.compose(P, Q, S); head.setMatrixAt(k, M);
      gp.set([P.x, P.y - .15, P.z], k * 3); glowG.setDrawRange(0, k + 1); glowG.attributes.position.needsUpdate = true;
      pole.count = head.count = k + 1;
    },
  };
}

/* ---------- verzonnen wereld ---------- */
export function buildProcWorld(r) {
  const w = clearWorld(); seed = 12345;
  const ext = Math.max(...r.pts.map(p => Math.max(Math.abs(p[0]), Math.abs(p[1])))) * 2 + 1800, seg = 200;
  const tg = new THREE.PlaneGeometry(ext, ext, seg, seg); tg.rotateX(-Math.PI / 2);
  const pos = tg.attributes.position, col = [], uv = tg.attributes.uv;
  const cA = new THREE.Color(0x4f8a35), cB = new THREE.Color(0x86a952), cC = new THREE.Color(0x3a6e2e), tmp = new THREE.Color();
  const hAt = (x, z) => { let y = noise2(x, z, r.amp) * r.k; const [d, bi] = r.nearest(x, z, 120); if (bi >= 0) { const t = Math.min(1, Math.max(0, (d - 9) / 90)); y = r.h[bi] - .3 + (y - r.h[bi] + .3) * t * t * (3 - 2 * t); } return y; };
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), y = hAt(x, z); pos.setY(i, y); uv.setXY(i, x / 6, z / 6);
    const t = Math.min(1, Math.max(0, (y - r.base) / 40)); tmp.copy(cA).lerp(cB, t).lerp(cC, (Math.sin(x * .01) * Math.cos(z * .013) + 1) * .25);
    col.push(tmp.r, tmp.g, tmp.b);
  }
  tg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); tg.computeVertexNormals();
  const ground = new THREE.Mesh(tg, new THREE.MeshLambertMaterial({ vertexColors: true, map: groundTex })); ground.receiveShadow = true; w.add(ground);
  w.add(ribbon(r, 3.6, .1, roadTex));
  const trees = treeSet(2200);
  for (let n = 0; n < 9000 && trees.meshes[0].count < 2200; n++) {
    const bi = Math.floor(rnd() * r.N), p = r.pts[bi], off = 9 + Math.pow(rnd(), 1.5) * 300, ang = rnd() * 6.283;
    const x = p[0] + Math.cos(ang) * off, z = p[1] + Math.sin(ang) * off; const [d] = r.nearest(x, z, 60); if (d < 8) continue;
    trees.add(x, hAt(x, z), z, .7 + rnd() * .7);
  }
  w.add(...trees.meshes);
  // kilometerpaaltjes
  const postG = new THREE.BoxGeometry(.25, 1.2, .12), postM = new THREE.MeshLambertMaterial({ color: 0xffffff });
  for (let s = 0; s < r.len; s += 500) {
    const i = Math.floor(s / r.len * r.N), p = r.pts[i], q = r.pts[(i + 1) % r.N], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    const m = new THREE.Mesh(postG, postM); m.position.set(p[0] - (q[1] - p[1]) / l * 5, r.h[i] + .6, p[1] + (q[0] - p[0]) / l * 5); m.castShadow = true; w.add(m);
  }
  // bergen in de verte
  const mts = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 6), new THREE.MeshLambertMaterial({ color: 0x8aa0ad, flatShading: true }), 40);
  const M = new THREE.Matrix4();
  for (let i = 0; i < 40; i++) { const a = i / 40 * 6.283 + rnd() * .1, rr = ext / 2 + 200 + rnd() * 300, hg = 150 + rnd() * 260, wd = 260 + rnd() * 240; M.makeScale(wd, hg, wd); M.setPosition(Math.cos(a) * rr, r.base + hg / 2 - 20, Math.sin(a) * rr); mts.setMatrixAt(i, M); }
  w.add(mts);
  scene.fog.near = 220; scene.fog.far = 1600;
  r.groundAt = hAt;
}

/* ---------- echte stad ---------- */
export function buildCity(r) {
  const w = clearWorld(); seed = 777;
  const d = r.city, G = d.grid, free = !!d.free;
  if (free && !d.roads) d.roads = d.edges.map(e => ({ c: e.c, p: e.p.map(q => [q[0], q[1]]) }));
  // Bebouwing rasteren (4 m) voor bomen/lantaarns
  const built = new Set(), CB = 4;
  const pip = (x, z, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const a = p[i], b = p[j]; if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
  for (const b of d.buildings) {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const q of b.p) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); z0 = Math.min(z0, q[1]); z1 = Math.max(z1, q[1]); }
    for (let x = Math.floor(x0 / CB); x <= Math.floor(x1 / CB); x++) for (let z = Math.floor(z0 / CB); z <= Math.floor(z1 / CB); z++) if (pip((x + .5) * CB, (z + .5) * CB, b.p)) built.add(x + ',' + z);
  }
  const isBuilt = (x, z) => built.has(Math.floor(x / CB) + ',' + Math.floor(z / CB));
  const urban = new Set(); for (const k of built) { const [a, b] = k.split(',').map(Number); urban.add(Math.floor(a * CB / 20) + ',' + Math.floor(b * CB / 20)); }

  // Terrein, plat onder het parcours
  const H = G.h.slice(), fIn = Math.max(12, G.s * .8), fRamp = Math.max(28, G.s * 1.6);
  if (!free) for (let j = 0; j < G.nz; j++) for (let i = 0; i < G.nx; i++) {
    const x = G.x0 + i * G.s, z = G.z0 + j * G.s; const [q, bi] = r.nearest(x, z, fIn + fRamp);
    if (bi >= 0) { const t = Math.min(1, Math.max(0, (q - fIn) / fRamp)); H[j * G.nx + i] = r.h[bi] - .35 + (H[j * G.nx + i] - r.h[bi] + .35) * t; }
  }
  const th = (x, z) => {
    const fx = Math.min(G.nx - 1.001, Math.max(0, (x - G.x0) / G.s)), fz = Math.min(G.nz - 1.001, Math.max(0, (z - G.z0) / G.s));
    const i = Math.floor(fx), j = Math.floor(fz), a = fx - i, b = fz - j, v = (ii, jj) => H[jj * G.nx + ii];
    return (v(i, j) * (1 - a) + v(i + 1, j) * a) * (1 - b) + (v(i, j + 1) * (1 - a) + v(i + 1, j + 1) * a) * b;
  };
  r.groundAt = free ? th : (x, z) => { const [q, bi] = r.nearest(x, z, 6); return bi >= 0 && q < 5.5 ? r.h[bi] : th(x, z); };
  {
    const v = [], c = [], uv = [], idx = [];
    const g1 = new THREE.Color(0x4d7f35), g2 = new THREE.Color(0x76a04c), pave = new THREE.Color(0xa7a197), tmp = new THREE.Color();
    for (let j = 0; j < G.nz; j++) for (let i = 0; i < G.nx; i++) {
      const x = G.x0 + i * G.s, z = G.z0 + j * G.s; v.push(x, H[j * G.nx + i], z); uv.push(x / 5, z / 5);
      let u = 0; const ci = Math.floor(x / 20), cj = Math.floor(z / 20);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (urban.has((ci + a) + ',' + (cj + b))) u++;
      tmp.copy(g1).lerp(g2, (Math.sin(x * .013) * Math.cos(z * .011) + 1) / 2).lerp(pave, Math.min(1, u / 4) * .92);
      c.push(tmp.r, tmp.g, tmp.b);
    }
    for (let j = 0; j < G.nz - 1; j++) for (let i = 0; i < G.nx - 1; i++) { const a = j * G.nx + i, b = a + 1, e = a + G.nx, f = e + 1; idx.push(a, e, b, b, e, f); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, map: groundTex })); m.receiveShadow = true; w.add(m);
    const far = new THREE.Mesh(new THREE.PlaneGeometry(30000, 30000).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x5f8c42 }));
    far.position.y = Math.min(...G.h) - 4; w.add(far);
  }
  // Zijstraten
  {
    const W = { primary: 4, trunk: 4.5, secondary: 3.6, tertiary: 3.2, residential: 2.9, living_street: 2.6, pedestrian: 3, unclassified: 2.7, service: 1.9, cycleway: 1.3, unknown: 2 };
    const v = [], uv = [], idx = []; let n = 0;
    for (const rd of d.roads) {
      const wd = W[rd.c] || 2, p = rd.p; if (p.length < 2) continue; let acc = 0;
      for (let i = 0; i < p.length; i++) {
        const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
        const nx = -dz / l * wd, nz = dx / l * wd, y = th(p[i][0], p[i][1]) + (free ? .16 : .12);
        if (i) acc += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
        v.push(p[i][0] + nx, y, p[i][1] + nz, p[i][0] - nx, y, p[i][1] - nz); uv.push(0, acc / 6, wd / 3, acc / 6);
        if (i) idx.push(n - 2, n - 1, n, n - 1, n + 1, n); n += 2;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: roadTex2, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
    m.receiveShadow = true; w.add(m);
  }
  // Parcours + stoepen
  const urbanAt = (x, z) => { const ci = Math.floor(x / 20), cj = Math.floor(z / 20); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (urban.has((ci + a) + ',' + (cj + b))) return true; return false; };
  const raw = r.pts.map(p => urbanAt(p[0], p[1]) ? 1 : 0), um = raw.map((_, i) => { let m = 0; for (let k = -6; k <= 6; k++) m = Math.max(m, raw[(i + k + r.N) % r.N]); return m; });
  if (!free) w.add(ribbon(r, 3.6, .18, roadTex), sidewalks(r, 3.6, 2.2, .18, i => um[i] ? 2.2 : 0));

  // Gebouwen: gevels met ramen, schuine daken bij kleine panden
  {
    const buf = () => ({ v: [], c: [], uv: [], idx: [], n: 0 });
    const chunks = new Map(), CS = 300; // gebouwen per vak van 300 m, zodat verre vakken niet getekend worden
    const chunk = (x, z) => { const k = Math.floor(x / CS) + ',' + Math.floor(z / CS); if (!chunks.has(k)) chunks.set(k, { brick: buf(), plaster: buf(), roof: buf(), cx: (Math.floor(x / CS) + .5) * CS, cz: (Math.floor(z / CS) + .5) * CS }); return chunks.get(k); };
    const brickCols = [0xb4644a, 0xa85a42, 0xc07454, 0x9a5340, 0xb87a5c, 0x8f4e3c].map(h => new THREE.Color(h));
    const plasterCols = [0xefe9dc, 0xe4dccb, 0xd9d3c6, 0xf3efe6, 0xcfc6b3].map(h => new THREE.Color(h));
    const roofCols = [0x5b3a30, 0x3f4247, 0x6b3b2d, 0x34373c].map(h => new THREE.Color(h));
    const tmp = new THREE.Color();
    for (const b of d.buildings) {
      const p = b.p; if (p.length < 3) continue;
      let area = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) area += (p[j][0] + p[i][0]) * (p[j][1] - p[i][1]); area = area / 2;
      const ccw = area > 0, A = Math.abs(area);
      const big = /church|cathedral|chapel/.test(b.c);
      let h = b.h || (big ? 20 : (b.c === 'garage' || b.c === 'shed' || A < 25) ? 3 : 5.5 + rnd() * 5 + (A > 400 ? 3 : 0));
      const base = b.y - 1.5, top = b.y + h;
      const ch = chunk(p[0][0], p[0][1]), roof = ch.roof;
      const useBrick = big ? false : rnd() < .62, W = useBrick ? ch.brick : ch.plaster;
      const wc = (useBrick ? brickCols : plasterCols)[Math.floor(rnd() * 6) % (useBrick ? 6 : 5)];
      for (let i = 0; i < p.length; i++) {
        const a = p[i], e = p[(i + 1) % p.length], L = Math.hypot(e[0] - a[0], e[1] - a[1]); if (L < .05) continue;
        const sh = .9 + rnd() * .1; tmp.copy(wc).multiplyScalar(sh);
        const n = W.n; const uL = Math.max(1, Math.round(L / 3.2));
        W.v.push(a[0], base, a[1], e[0], base, e[1], e[0], top, e[1], a[0], top, a[1]);
        const v0 = (base - b.y) / 3.1, v1 = (top - b.y) / 3.1;
        W.uv.push(0, v0, uL, v0, uL, v1, 0, v1);
        for (let k = 0; k < 4; k++) W.c.push(tmp.r, tmp.g, tmp.b);
        if (ccw) W.idx.push(n, n + 2, n + 1, n, n + 3, n + 2); else W.idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
        W.n += 4;
      }
      // dak
      const rc = big ? new THREE.Color(0x3d4a52) : roofCols[Math.floor(rnd() * 4)];
      let cx = 0, cz = 0; for (const q of p) { cx += q[0]; cz += q[1]; } cx /= p.length; cz /= p.length;
      let minR = 1e9; for (const q of p) minR = Math.min(minR, Math.hypot(q[0] - cx, q[1] - cz));
      const pitched = !b.h && A < 450 && h > 4 && p.length <= 12;
      if (pitched) {
        const rh = Math.min(5, Math.max(1.5, minR * .8));
        const c0 = roof.n; roof.v.push(cx, top + rh, cz); roof.uv.push(cx / 2, cz / 2); roof.c.push(rc.r, rc.g, rc.b); roof.n++;
        for (const q of p) { roof.v.push(q[0], top, q[1]); roof.uv.push(q[0] / 2, q[1] / 2 + 1); roof.c.push(rc.r, rc.g, rc.b); roof.n++; }
        for (let i = 0; i < p.length; i++) { const a = c0 + 1 + i, e = c0 + 1 + (i + 1) % p.length; if (ccw) roof.idx.push(c0, e, a); else roof.idx.push(c0, a, e); }
      } else {
        let tri; try { tri = THREE.ShapeUtils.triangulateShape(p.map(q => new THREE.Vector2(q[0], q[1])), []); } catch (e) { tri = []; }
        const s0 = roof.n; const fc = tmp.setHex(0x6d6a66);
        for (const q of p) { roof.v.push(q[0], top, q[1]); roof.uv.push(q[0] / 2, q[1] / 2); roof.c.push(fc.r, fc.g, fc.b); roof.n++; }
        for (const t of tri) roof.idx.push(s0 + t[0], s0 + t[2], s0 + t[1], s0 + t[0], s0 + t[1], s0 + t[2]);
      }
    }
    const mk = (o, map) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(o.v, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(o.c, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(o.uv, 2)); g.setIndex(o.idx); g.computeVertexNormals();
      const mat = map === brickTex ? facadeMats.brick : map === plasterTex ? facadeMats.plaster : new THREE.MeshLambertMaterial({ vertexColors: true, map, side: THREE.DoubleSide });
      const m = new THREE.Mesh(g, mat); m.castShadow = true; m.receiveShadow = true; return m;
    };
    w.userData.chunks = [];
    for (const c of chunks.values()) {
      const g = new THREE.Group(); g.userData.c = [c.cx, c.cz];
      for (const [o, map] of [[c.brick, brickTex], [c.plaster, plasterTex], [c.roof, roofTex]]) if (o.n) g.add(mk(o, map));
      w.add(g); w.userData.chunks.push(g);
    }
  }
  // Straatbomen en lantaarnpalen langs het parcours, plus bomen in open groen
  const trees = treeSet(9000), lp = lamps(1200);
  for (let s = 0, k = 0; !free && s < r.len; s += 16, k++) {
    const i = Math.floor(s / r.len * r.N), p = r.pts[i], q = r.pts[(i + 2) % r.N], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    const nx = -(q[1] - p[1]) / l, nz = (q[0] - p[0]) / l;
    for (const side of [1, -1]) {
      const off = 3.6 + 1.6, x = p[0] + nx * off * side, z = p[1] + nz * off * side;
      if (isBuilt(x + nx * side * 2, z + nz * side * 2) || isBuilt(x, z)) continue;
      if ((k + (side > 0 ? 0 : 1)) % 2 === 0) trees.add(x + nx * side * 1.4, r.h[i], z + nz * side * 1.4, .75 + rnd() * .35);
      else if (k % 2 === 1 && um[i]) lp.add(x, r.h[i], z, Math.atan2(-nx * side, -nz * side));
    }
  }
  for (const l of (d.landuse || [])) {
    if (!/orchard|forest|park/.test(l.c)) continue;
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const q of l.p) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); z0 = Math.min(z0, q[1]); z1 = Math.max(z1, q[1]); }
    const sp = l.c === 'orchard' ? 6 : 9, sc = l.c === 'orchard' ? .45 : .9, cols = Math.max(1, Math.floor((x1 - x0) / sp)), rows = Math.max(1, Math.floor((z1 - z0) / (sp * .7)));
    const want = Math.min(220, Math.ceil(cols * rows * .5)); let k = 0;
    for (let t = 0; t < want * 3 && k < want; t++) {
      // boomgaard: op rijen; bos/park: verspreid
      const x = l.c === 'orchard' ? x0 + (Math.floor(rnd() * cols) + .5) * sp : x0 + rnd() * (x1 - x0);
      const z = l.c === 'orchard' ? z0 + (Math.floor(rnd() * rows) + .5) * sp * .7 : z0 + rnd() * (z1 - z0);
      if (!pip(x, z, l.p) || isBuilt(x, z) || r.nearest(x, z, 12)[0] < 7) continue;
      trees.add(x, th(x, z), z, sc * (.85 + rnd() * .3)); k++;
    }
  }
  for (let t = 0; t < 30000 && trees.meshes[0].count < 2600; t++) {
    const x = G.x0 + rnd() * G.nx * G.s, z = G.z0 + rnd() * G.nz * G.s;
    if (isBuilt(x, z) || urban.has(Math.floor(x / 20) + ',' + Math.floor(z / 20)) && rnd() < .85) continue;
    const [q] = r.nearest(x, z, 30); if (q < 8) continue;
    trees.add(x, th(x, z), z, .7 + rnd() * .7);
  }
  w.add(...trees.meshes, ...lp.meshes);
  scene.fog.near = 160; scene.fog.far = 1200;
}

/* ---------- renner ---------- */
export function buildRider(jc = 0x0c8fd6, jc2 = 0xffffff) {
  const g = new THREE.Group();
  const M = c => new THREE.MeshLambertMaterial({ color: c });
  const tire = M(0x15171a), rim = M(0x2b2f35), frame = new THREE.MeshPhongMaterial({ color: 0xff6a13, shininess: 60 }), dark = M(0x1d2127);
  const jersey = M(jc), jersey2 = M(jc2), shorts = M(0x15181c), skin = M(0xd9a27c), shoe = M(0xf2f2f2);
  const bar = (a, b, mat, r = .022) => {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b), l = va.distanceTo(vb);
    const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, l, 8), mat);
    c.position.copy(va).add(vb).multiplyScalar(.5); c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize());
    c.castShadow = true; return c;
  };
  const wheel = z => {
    const w = new THREE.Group(); w.position.set(0, .35, z);
    const t = new THREE.Mesh(new THREE.TorusGeometry(.335, .028, 8, 32), tire); t.rotation.y = Math.PI / 2; t.castShadow = true;
    const r = new THREE.Mesh(new THREE.TorusGeometry(.3, .018, 6, 32), rim); r.rotation.y = Math.PI / 2;
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(.03, .03, .1, 8), rim); hub.rotation.z = Math.PI / 2;
    w.add(t, r, hub);
    for (let i = 0; i < 8; i++) { const s = new THREE.Mesh(new THREE.BoxGeometry(.006, .58, .006), rim); s.rotation.x = i * Math.PI / 8; w.add(s); }
    return w;
  };
  const wf = wheel(.52), wr = wheel(-.48); g.add(wf, wr);
  g.add(
    bar([0, .35, -.48], [0, .37, -.03], frame, .018), bar([0, .37, -.03], [0, .86, -.17], frame, .024), bar([0, .86, -.17], [0, .84, .4], frame, .022),
    bar([0, .37, -.03], [0, .82, .42], frame, .03), bar([0, .84, .42], [0, .35, .52], frame, .02), bar([0, .35, -.48], [0, .86, -.17], frame, .016),
    bar([0, .86, -.17], [0, .95, -.2], dark, .014), bar([0, .84, .42], [0, .92, .44], dark, .02)
  );
  const saddle = new THREE.Mesh(new THREE.BoxGeometry(.13, .04, .26), dark); saddle.position.set(0, .97, -.2); g.add(saddle);
  g.add(bar([-.2, .92, .48], [.2, .92, .48], dark, .014), bar([.2, .92, .48], [.2, .82, .56], dark, .014), bar([-.2, .92, .48], [-.2, .82, .56], dark, .014));
  // lichaam
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(.16, .42, 4, 10), jersey); torso.castShadow = true;
  torso.position.set(0, 1.18, .1); torso.rotation.x = -1.05; torso.scale.set(1.1, 1, .85); g.add(torso);
  const stripe = new THREE.Mesh(new THREE.CapsuleGeometry(.163, .1, 4, 10), jersey2); stripe.position.set(0, 1.2, .13); stripe.rotation.x = -1.05; stripe.scale.set(1.1, 1, .85); g.add(stripe);
  const hips = new THREE.Mesh(new THREE.SphereGeometry(.17, 12, 10), shorts); hips.position.set(0, 1.0, -.17); hips.scale.set(1, .8, 1); hips.castShadow = true; g.add(hips);
  const head = new THREE.Mesh(new THREE.SphereGeometry(.11, 14, 12), skin); head.position.set(0, 1.42, .44); g.add(head);
  const helm = new THREE.Mesh(new THREE.SphereGeometry(.135, 14, 10, 0, 6.3, 0, 1.6), M(0xffffff)); helm.position.set(0, 1.45, .42); helm.scale.set(1, .85, 1.25); helm.castShadow = true; g.add(helm);
  const visor = new THREE.Mesh(new THREE.BoxGeometry(.2, .035, .05), M(0x111111)); visor.position.set(0, 1.42, .55); g.add(visor);
  for (const sd of [1, -1]) { g.add(bar([sd * .17, 1.33, .3], [sd * .19, 1.08, .42], jersey, .045), bar([sd * .19, 1.08, .42], [sd * .2, .93, .53], skin, .035)); }
  const legs = [];
  for (const sd of [1, -1]) {
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(.075, 1, 4, 8), shorts), shin = new THREE.Mesh(new THREE.CapsuleGeometry(.055, 1, 4, 8), skin), foot = new THREE.Mesh(new THREE.BoxGeometry(.09, .07, .24), shoe);
    for (const m of [thigh, shin, foot]) { m.castShadow = true; g.add(m); }
    legs.push({ sd, thigh, shin, foot });
  }
  g.userData = { wf, wr, legs };
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return g;
}
const Y = new THREE.Vector3(0, 1, 0);
function place(m, a, b, len) { m.position.copy(a).add(b).multiplyScalar(.5); m.scale.set(1, a.distanceTo(b) / (len + .15), 1); m.quaternion.setFromUnitVectors(Y, b.clone().sub(a).normalize()); }
export function animRider(rider, phase, wheelTurn) {
  const { wf, wr, legs } = rider.userData;
  wf.rotation.x += wheelTurn; wr.rotation.x += wheelTurn;
  for (const L of legs) {
    const a = phase + (L.sd > 0 ? 0 : Math.PI);
    const hip = new THREE.Vector3(L.sd * .1, .99, -.16);
    const foot = new THREE.Vector3(L.sd * .11, .37 + Math.sin(a) * .17, -.03 + Math.cos(a) * .17);
    const d = hip.distanceTo(foot), l1 = .47, l2 = .46;
    const k = Math.sqrt(Math.max(0, l1 * l1 - (d / 2) ** 2));
    const dir = foot.clone().sub(hip).normalize(), perp = new THREE.Vector3(0, dir.z, -dir.y).normalize();
    const knee = hip.clone().add(foot).multiplyScalar(.5).add(perp.multiplyScalar(-k));
    place(L.thigh, hip, knee, 1); place(L.shin, knee, foot, 1);
    L.foot.position.set(foot.x, foot.y - .03, foot.z + .04);
  }
}

// Verre gebouwvakken verbergen (scheelt veel rekenwerk op een tablet)
export function cullChunks(p, far = 1100) {
  const ch = world.userData.chunks; if (!ch) return;
  for (const g of ch) g.visible = Math.hypot(g.userData.c[0] - p.x, g.userData.c[1] - p.z) < far;
}
