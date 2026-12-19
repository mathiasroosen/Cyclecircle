// 3D-wereld: renderer, lucht, licht, texturen, renner, verzonnen en echte wereld
import * as THREE from 'three';
import { noise2 } from './route.js';
import { cfg } from './state.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
const aMin = a => { let m = Infinity; for (const v of a) if (v < m) m = v; return m; }, aMax = a => { let m = -Infinity; for (const v of a) if (v > m) m = v; return m; }; // geen spread: lange lijsten laten de stack overlopen

export const canvas = document.getElementById('scene');
export const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, cfg.quality === 'hoog' ? 1.75 : 1.25));
renderer.toneMapping = THREE.AgXToneMapping; // natuurlijkere kleuren en hooglichten dan ACES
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
  uniforms: { top: { value: new THREE.Color(0x2f7fd0) }, mid: { value: new THREE.Color(0x8ec3ea) }, hor: { value: HORIZON }, sun: { value: new THREE.Vector3(.45, .55, .7).normalize() }, time: { value: 0 }, cover: { value: .45 }, cloud: { value: new THREE.Color(0xffffff) }, cshade: { value: new THREE.Color(0xb7c2cc) } },
  vertexShader: 'varying vec3 vP;void main(){vP=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: `uniform vec3 top,mid,hor,sun,cloud,cshade;uniform float time,cover;varying vec3 vP;
    float hs(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
    float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hs(i),hs(i+vec2(1,0)),f.x),mix(hs(i+vec2(0,1)),hs(i+vec2(1,1)),f.x),f.y);}
    float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<5;i++){v+=a*ns(p);p=p*2.03+vec2(1.7,9.2);a*=.5;}return v;}
    void main(){vec3 d=normalize(vP);float h=d.y;vec3 c=mix(hor,mid,smoothstep(-.02,.18,h));c=mix(c,top,smoothstep(.18,.75,h));
    float s=max(dot(d,sun),0.);c+=vec3(1.,.9,.7)*(pow(s,600.)*1.6+pow(s,12.)*.18);
    if(h>0.){vec2 uv=d.xz/(h+.12)*1.6+vec2(time*.004,time*.0015);float n=fbm(uv),n2=fbm(uv*2.3+3.);
      float cl=smoothstep(1.-cover,1.-cover+.35,n*.75+n2*.35)*smoothstep(0.,.12,h);
      vec3 cc=mix(cshade,cloud,smoothstep(.3,.9,n2))+vec3(1.,.85,.6)*pow(s,6.)*.35;c=mix(c,cc,cl*.92);}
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

const PBR = cfg.quality !== 'laag', TEX = new THREE.TextureLoader(), texBase = new URL('../assets/tex/', import.meta.url).href;
const tintMask = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `#if defined( USE_COLOR ) && defined( USE_MAP )
  diffuseColor.rgb *= mix( vec3( 1.0 ), vColor.rgb, clamp( sampledDiffuseColor.a * 2.0 - 1.0, 0.0, 1.0 ) ); diffuseColor.a = opacity;
#elif defined( USE_COLOR )
  diffuseColor.rgb *= vColor.rgb;
#endif`); };
function loadInto(tex, name) { // vervangt het canvasbeeld zodra de echte textuur binnen is
  if (!PBR) return; TEX.load(texBase + name + '.webp', t => { tex.image = t.image; tex.needsUpdate = true; });
}
const normals = new Map(); // kleurtextuur -> normal map
function normalFor(tex, name, scale = 1, repeat) {
  if (!PBR) return null; const n = TEX.load(texBase + name + '_n.webp', () => { for (const m of allMats) if (m.map && normals.get(m.map) === n) { m.normalMap = n; m.needsUpdate = true; } });
  n.wrapS = n.wrapT = THREE.RepeatWrapping; if (repeat) n.repeat.copy(repeat); n.anisotropy = 4; n.userData.scale = scale; normals.set(tex, n); return n;
}
const allMats = new Set();
// Asfalt met witte middenstreep (1 tegel = 12 m lang, 7,2 m breed)
export const roadTex = canvasTex(128, 512, (x, w, h) => {
  x.fillStyle = '#4b4f54'; x.fillRect(0, 0, w, h);
  speckle(x, w, h, 7000, ['#55595e', '#42464b', '#5c6065', '#3d4146']);
  x.fillStyle = 'rgba(0,0,0,.12)'; x.fillRect(0, 0, 10, h); x.fillRect(w - 10, 0, 10, h);
  x.fillStyle = '#e9e9e4'; x.fillRect(w / 2 - 2, 0, 4, 140);
  x.fillStyle = 'rgba(233,233,228,.9)'; x.fillRect(12, 0, 3, h); x.fillRect(w - 15, 0, 3, h);
});
// Asfalt zonder lijnen (zijstraten)
// wegdek: droog mat, nat glanzend met weerspiegelde lucht (zie weather.js)
export const roadMats = new Map();
function roadMat(tex, extra) {
  const k = tex.uuid + (extra.side || 0) + extra.polygonOffsetFactor;
  if (!roadMats.has(k)) { const m = new THREE.MeshStandardMaterial({ map: tex, roughness: .95, metalness: 0, envMapIntensity: 0, ...extra }); const n = normals.get(tex); if (n && n.image) m.normalMap = n; m.normalScale.setScalar(n ? n.userData.scale : 1); allMats.add(m); roadMats.set(k, m); }
  return roadMats.get(k);
}
// kasseien: rijen ronde, grijsbruine stenen
export const cobTex = canvasTex(256, 256, (x, w, h) => {
  x.fillStyle = '#3c3a36'; x.fillRect(0, 0, w, h);
  const sw = 21, sh = 16;
  for (let row = 0; row * sh < h; row++) for (let c = -1; c * sw < w; c++) {
    const ox = c * sw + (row % 2 ? sw / 2 : 0) + (rnd() - .5) * 3, oy = row * sh + (rnd() - .5) * 2, l = 92 + rnd() * 50, t = rnd();
    x.fillStyle = `rgb(${l + 8 * t | 0},${l + 3 | 0},${l - 6 * t | 0})`;
    x.beginPath(); x.ellipse(ox + sw / 2, oy + sh / 2, sw / 2 - 1.6, sh / 2 - 1.6, (rnd() - .5) * .2, 0, 6.283); x.fill();
    x.fillStyle = 'rgba(255,255,255,.14)'; x.beginPath(); x.ellipse(ox + sw / 2 - 2, oy + sh / 2 - 2, sw / 4, sh / 5, 0, 0, 6.283); x.fill();
  }
});
cobTex.repeat.set(3.5, 1);
loadInto(cobTex, 'cobble'); normalFor(cobTex, 'cobble', 1.2, cobTex.repeat);
export const roadTex2 = canvasTex(128, 128, (x, w, h) => { x.fillStyle = '#50545a'; x.fillRect(0, 0, w, h); speckle(x, w, h, 2500, ['#5a5e63', '#464a4f', '#3f4348']); });
{ const an = normalFor(roadTex, 'asphalt', .6); if (an) normals.set(roadTex2, an); }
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
// benedenverdieping: winkelpuien (4 traveeën met elk een eigen uithangbord) en woninggevel met deur + raam
const SIGNS = ['#22364f', '#5a1f22', '#24382c', '#3a3a3a', '#1b1b1b', '#4a3b2a', '#6b6b66', '#2d4a4a'];
// letters op het uithangbord: korte blokjes die van ver als tekst lezen
const fakeText = (x, cx, cy, wMax, hh, col) => { x.fillStyle = col; let px = cx - wMax / 2; const n = 5 + Math.floor(Math.random() * 6), lw = wMax / n; for (let k = 0; k < n; k++) { if (Math.random() < .12) { px += lw; continue; } x.fillRect(px + lw * .12, cy - hh / 2 + (Math.random() < .2 ? hh * .2 : 0), lw * .72, hh * (Math.random() < .2 ? .8 : 1)); px += lw; } };
const shopDraw = lit => (x, w, h) => {
  const bw = w / 4;
  for (let i = 0; i < 4; i++) {
    const o = i * bw; x.save(); x.translate(o, 0);
    const sc = SIGNS[(i * 3 + 1) % SIGNS.length], light = i % 2 ? '#f1e9d6' : '#e8c76a';
    const gx = 8, gy = h * .3, gw = bw - 16, gh = h * .64;
    if (!lit) {
      x.fillStyle = '#d8d2c6'; x.fillRect(0, 0, bw, h); // natuursteen omlijsting
      x.fillStyle = sc; x.fillRect(3, h * .05, bw - 6, h * .17); x.fillStyle = 'rgba(255,255,255,.08)'; x.fillRect(3, h * .05, bw - 6, h * .03);
      fakeText(x, bw / 2, h * .135, bw * .62, h * .07, light);
      x.fillStyle = '#2a2c30'; x.fillRect(gx - 3, gy - 3, gw + 6, gh + 6);
      // etalage: donker glas met lucht- en straatweerspiegeling en wat koopwaar
      const g = x.createLinearGradient(0, gy, 0, gy + gh); g.addColorStop(0, '#8ea3b4'); g.addColorStop(.35, '#4a5b69'); g.addColorStop(1, '#1e262e'); x.fillStyle = g; x.fillRect(gx, gy, gw, gh);
      for (let k = 0; k < 7; k++) { x.fillStyle = `rgba(${200 + Math.random() * 55},${180 + Math.random() * 60},${150 + Math.random() * 80},${.1 + Math.random() * .12})`; x.fillRect(gx + 4 + Math.random() * (gw - 20), gy + gh * (.45 + Math.random() * .3), 6 + Math.random() * 14, gh * (.1 + Math.random() * .2)); }
      x.fillStyle = 'rgba(255,255,255,.13)'; x.beginPath(); x.moveTo(gx, gy + gh * .7); x.lineTo(gx + gw * .45, gy); x.lineTo(gx + gw * .62, gy); x.lineTo(gx + gw * .1, gy + gh); x.fill();
      x.fillStyle = '#2a2c30'; x.fillRect(gx + gw * .64, gy, 3, gh); // deur
      x.fillStyle = 'rgba(0,0,0,.25)'; x.fillRect(0, h * .95, bw, h * .05);
    } else {
      x.fillStyle = '#000'; x.fillRect(0, 0, bw, h);
      x.fillStyle = `rgba(255,${205 + i * 10},${150 + i * 15},.95)`; x.fillRect(gx, gy, gw, gh);
      x.fillStyle = sc; x.fillRect(3, h * .05, bw - 6, h * .17); fakeText(x, bw / 2, h * .135, bw * .62, h * .07, '#fff6dc');
    }
    x.restore();
  }
};
export const shopTex = canvasTex(512, 128, shopDraw(false));
const shopLit = canvasTex(512, 128, shopDraw(true));
const houseDraw = (x, w, h) => {
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, w, h);
  x.fillStyle = 'rgba(0,0,0,.07)'; for (let y = 0; y < h; y += 8) { x.fillRect(0, y, w, 1); for (let i = (y / 8) % 2 ? 0 : 12; i < w; i += 24) x.fillRect(i, y, 1, 8); }
  x.fillStyle = 'rgba(0,0,0,.25)'; x.fillRect(0, h * .9, w, h * .1); // plint
  // deur (links)
  const dx = w * .14, dw = w * .2, dy = h * .22; x.fillStyle = '#e8e2d6'; x.fillRect(dx - 5, dy - 5, dw + 10, h * .68 + 5);
  x.fillStyle = '#3b2a20'; x.fillRect(dx, dy, dw, h * .68); x.fillStyle = 'rgba(255,255,255,.12)'; x.fillRect(dx + 5, dy + 6, dw - 10, h * .2);
  x.fillStyle = '#c9a54a'; x.fillRect(dx + dw - 8, dy + h * .38, 4, 4);
  // raam (rechts)
  const wx = w * .6, ww = w * .26, wy = h * .2, wh = h * .52;
  x.fillStyle = '#f4f1ea'; x.fillRect(wx - 5, wy - 5, ww + 10, wh + 10);
  const g = x.createLinearGradient(0, wy, 0, wy + wh); g.addColorStop(0, '#5d7489'); g.addColorStop(1, '#22313f'); x.fillStyle = g; x.fillRect(wx, wy, ww, wh);
  x.fillStyle = '#f4f1ea'; x.fillRect(wx + ww / 2 - 2, wy, 4, wh); x.fillStyle = '#d9d4c8'; x.fillRect(wx - 8, wy + wh + 4, ww + 16, 6);
};
export const houseTex = canvasTex(256, 128, houseDraw);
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
// Echte materialen: gegenereerde texturen (tools/gentex.py) met reliëf (normal map). Alfa van de kleurtextuur
// is een tintmasker (0,5 = eigen kleur zoals raam en kozijn, 1 = muur die de gebouwkleur krijgt).
function wallMat(map, lit, roughness = .9) {
  const opts = { vertexColors: true, map, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: lit, emissiveIntensity: 0 };
  const m = PBR ? new THREE.MeshStandardMaterial({ ...opts, roughness, metalness: 0, normalScale: new THREE.Vector2(.9, .9) }) : new THREE.MeshLambertMaterial(opts);
  m.onBeforeCompile = tintMask; m.customProgramCacheKey = () => 'tint'; allMats.add(m); return m;
}
export const brick2Tex = canvasTex(128, 128, facadeDraw(true)), plaster2Tex = canvasTex(128, 128, facadeDraw(false));
export const stoneTex = canvasTex(64, 64, (x, w, h) => { x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); speckle(x, w, h, 300, ['rgba(0,0,0,.06)']); });
export const facadeMats = {
  brick: wallMat(brickTex, litTex), brick2: wallMat(brick2Tex, litTex), plaster: wallMat(plasterTex, litTex), plaster2: wallMat(plaster2Tex, litTex),
  shop: wallMat(shopTex, shopLit, .6), house: wallMat(houseTex, litTex), stone: wallMat(stoneTex, null),
};
for (const [t, n] of [[brickTex, 'brick1'], [brick2Tex, 'brick2'], [plasterTex, 'plaster1'], [plaster2Tex, 'plaster2'], [shopTex, 'shop'], [houseTex, 'house'], [stoneTex, 'stone']]) { loadInto(t, n); normalFor(t, n); }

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
export const roofMat = PBR ? new THREE.MeshStandardMaterial({ vertexColors: true, map: roofTex, side: THREE.DoubleSide, roughness: .8, metalness: 0 }) : new THREE.MeshLambertMaterial({ vertexColors: true, map: roofTex, side: THREE.DoubleSide });
allMats.add(roofMat); loadInto(roofTex, 'roof'); normalFor(roofTex, 'roof');

/* ---------- wereld-groep ---------- */
export let world = new THREE.Group(); scene.add(world);
export function clearWorld() {
  scene.remove(world);
  world.traverse(o => { if (o.geometry) o.geometry.dispose(); });
  world = new THREE.Group(); scene.add(world);
  return world;
}

function ribbon(r, W, lift, tex, uScale = 12, from = 0, to = r.N, off = -3) {
  const v = [], uv = [], idx = [];
  for (let i = from; i <= to; i++) {
    const p = r.pts[i % r.N], q = r.pts[(i + 1) % r.N], o = r.pts[(i - 1 + r.N) % r.N];
    const dx = q[0] - o[0], dz = q[1] - o[1], l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l, y = r.h[i % r.N] + lift;
    v.push(p[0] + nx * W, y, p[1] + nz * W, p[0] - nx * W, y, p[1] - nz * W);
    const u = r.s[i % r.N] / uScale; uv.push(0, u, 1, u);
    if (i < to) { const a = (i - from) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, roadMat(tex, { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: off, polygonOffsetUnits: off }));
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
// Boomkruin: bobbelige kern plus gekruiste kaarten met uitgesneden blaadjes; normalen wijzen van het midden weg
// zodat de kruin als één zachte bol belicht wordt (zoals in moderne games). Op 'laag' de oude veelvlakken.
const leafTex = canvasTex(16, 16, (x, w, h) => { x.fillStyle = '#c8d6c0'; x.fillRect(0, 0, w, h); });
loadInto(leafTex, 'leaves');
const leafMat = PBR ? new THREE.MeshLambertMaterial({ map: leafTex, alphaTest: .62, side: THREE.DoubleSide }) : new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true });
function crownGeo(R) {
  if (!PBR) return new THREE.IcosahedronGeometry(R, 1);
  const core = new THREE.IcosahedronGeometry(R * .78, 1), p = core.attributes.position, nrm = [], uv = [];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), l = Math.hypot(x, y, z), k = 1 + .22 * Math.sin(x * 2.1 + y * 1.3) * Math.cos(z * 1.7 - y * .9);
    p.setXYZ(i, x * k, y * k * .92, z * k); nrm.push(x / l, y / l, z / l); uv.push(x / R * .5 + .5, y / R * .5 + .5);
  }
  core.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); core.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const parts = [core]; let sd = 11;
  const rr = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 12; k++) {
    const th = rr() * 6.283, ph = Math.acos(rr() * 1.7 - .75), d = new THREE.Vector3(Math.sin(ph) * Math.cos(th), Math.cos(ph), Math.sin(ph) * Math.sin(th));
    const g = new THREE.PlaneGeometry(R * 1.25, R * 1.25); g.rotateZ(rr() * 6.28); g.lookAt(d.clone().add(new THREE.Vector3(rr() - .5, rr() - .5, rr() - .5).multiplyScalar(.8)));
    g.translate(d.x * R * .72, d.y * R * .66, d.z * R * .72);
    const n = g.attributes.normal; const q = g.attributes.position;
    for (let i = 0; i < n.count; i++) { const v = new THREE.Vector3(q.getX(i), q.getY(i), q.getZ(i)).normalize(); n.setXYZ(i, v.x, v.y, v.z); }
    parts.push(g);
  }
  return mergeGeometries(parts.map(g => g.index ? g.toNonIndexed() : g));
}
const crownA = crownGeo(2.3), crownB = crownGeo(1.7);
function treeSet(max, blossom = false) {
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(.18, .3, 3, 6), new THREE.MeshLambertMaterial({ color: 0x5e4630 }), max);
  const c1 = new THREE.InstancedMesh(crownA, leafMat, max);
  const c2 = new THREE.InstancedMesh(crownB, leafMat, max);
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
      if (blossom) { const pk = rnd(); col.setHSL(pk < .55 ? .95 : .1, pk < .55 ? .55 : .2, .86 + rnd() * .06); c1.setColorAt(k, col); col.setHSL(.27, .35, .55 + rnd() * .1); col.lerp(new THREE.Color(0xffffff), .55); c2.setColorAt(k, col); }
      else { col.setHSL(.27 + rnd() * .06, .45, .32 + rnd() * .1); c1.setColorAt(k, col); col.offsetHSL(0, 0, .06); c2.setColorAt(k, col); }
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
  const ext = aMax(r.pts.map(p => Math.max(Math.abs(p[0]), Math.abs(p[1])))) * 2 + 1800, seg = r.terrain ? Math.round(Math.min(380, Math.max(200, ext / 28))) : 200;
  const tg = new THREE.PlaneGeometry(ext, ext, seg, seg); tg.rotateX(-Math.PI / 2);
  const pos = tg.attributes.position, col = [], uv = tg.attributes.uv;
  const cA = new THREE.Color(0x4f8a35), cB = new THREE.Color(0x86a952), cC = new THREE.Color(0x3a6e2e), tmp = new THREE.Color();
  const base = r.terrain || ((x, z) => noise2(x, z, r.amp) * r.k), sink = r.terrain ? .7 : .3;
  const hAt = (x, z) => { let y = base(x, z); const [d, bi] = r.nearest(x, z, 120); if (bi >= 0) { const t = Math.min(1, Math.max(0, (d - 9) / 90)); y = r.h[bi] - sink + (y - r.h[bi] + sink) * t * t * (3 - 2 * t); } return y; };
  const cMd = new THREE.Color(0x9fae6a), cRk = new THREE.Color(0x8a8378), cSn = new THREE.Color(0xf2f5f7);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), y = hAt(x, z); pos.setY(i, y); uv.setXY(i, x / 6, z / 6);
    const t = Math.min(1, Math.max(0, (y - r.base) / 40)); tmp.copy(cA).lerp(cB, t).lerp(cC, (Math.sin(x * .01) * Math.cos(z * .013) + 1) * .25);
    if (r.alpine) { const v = Math.sin(x * .013 + z * .007) * 60; if (y > 1750 + v) tmp.lerp(cMd, Math.min(1, (y - 1750 - v) / 250)); if (y > 2150 + v) tmp.lerp(cRk, Math.min(1, (y - 2150 - v) / 300)); if (y > 2700 + v) tmp.lerp(cSn, Math.min(1, (y - 2700 - v) / 200)); }
    col.push(tmp.r, tmp.g, tmp.b);
  }
  tg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); tg.computeVertexNormals();
  const ground = new THREE.Mesh(tg, new THREE.MeshLambertMaterial({ vertexColors: true, map: groundTex })); ground.receiveShadow = true; w.add(ground);
  if (r.cobAB) { const [a, b] = r.cobAB; w.add(ribbon(r, 3.6, .1, roadTex, 12, 0, a)); w.add(ribbon(r, 3.6, .14, cobTex, 1.9, a, b)); w.add(ribbon(r, 3.6, .1, roadTex, 12, b, r.N)); }
  else w.add(ribbon(r, 3.6, .1, roadTex));
  const TN = r.treeN || 2200, trees = treeSet(TN);
  for (let n = 0; n < TN * 4 && trees.meshes[0].count < TN; n++) {
    const bi = Math.floor(rnd() * r.N), p = r.pts[bi], off = 9 + Math.pow(rnd(), 1.5) * 300, ang = rnd() * 6.283;
    const x = p[0] + Math.cos(ang) * off, z = p[1] + Math.sin(ang) * off; const [d] = r.nearest(x, z, 60); if (d < 8) continue;
    const y = hAt(x, z); if (r.alpine && y > 2000 + rnd() * 250) continue;
    trees.add(x, y, z, .7 + rnd() * .7);
  }
  if (r.kom) w.add(...banners(r));
  w.add(...trees.meshes);
  // kilometerpaaltjes
  const postG = new THREE.BoxGeometry(.25, 1.2, .12), postM = new THREE.MeshLambertMaterial({ color: 0xffffff });
  for (let s = 0; s < r.len; s += 500) {
    const i = Math.floor(s / r.len * r.N), p = r.pts[i], q = r.pts[(i + 1) % r.N], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    const m = new THREE.Mesh(postG, postM); m.position.set(p[0] - (q[1] - p[1]) / l * 5, r.h[i] + .6, p[1] + (q[0] - p[0]) / l * 5); m.castShadow = true; w.add(m);
  }
  // bergen in de verte
  const mts = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 6), new THREE.MeshLambertMaterial({ color: 0x8aa0ad, flatShading: true }), 40);
  const M = new THREE.Matrix4(), rel = r.terrain ? aMax(r.h) - r.base : 0;
  for (let i = 0; i < 40; i++) { const a = i / 40 * 6.283 + rnd() * .1, rr = ext / 2 + 200 + rnd() * 300, hg = (150 + rnd() * 260) * (1 + rel / 400), wd = (260 + rnd() * 240) * (1 + rel / 900); M.makeScale(wd, hg, wd); M.setPosition(Math.cos(a) * rr, r.base + hg / 2 - 20, Math.sin(a) * rr); mts.setMatrixAt(i, M); }
  w.add(mts);
  scene.fog.near = 220; scene.fog.far = 1600;
  r.groundAt = hAt;
}

// spandoeken over de weg aan de voet en op de top van een klim
function banners(r) {
  const out = [], mk = (d, text, col) => {
    const i = Math.min(r.N - 1, Math.max(0, Math.round(d / r.len * r.N))), p = r.pts[i], q = r.pts[(i + 2) % r.N], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    const nx = -(q[1] - p[1]) / l, nz = (q[0] - p[0]) / l, y = r.h[i], g = new THREE.Group();
    const postM = new THREE.MeshLambertMaterial({ color: 0x22282e }), postG = new THREE.CylinderGeometry(.12, .12, 6.2, 8);
    for (const sd of [-1, 1]) { const m = new THREE.Mesh(postG, postM); m.position.set(nx * 4.8 * sd, 3.1, nz * 4.8 * sd); m.castShadow = true; g.add(m); }
    const c = document.createElement('canvas'); c.width = 1024; c.height = 128; const x = c.getContext('2d');
    x.fillStyle = col; x.fillRect(0, 0, 1024, 128); x.fillStyle = '#fff'; x.font = '800 italic 78px "Barlow Condensed",Inter,sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, 512, 68);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    const b = new THREE.Mesh(new THREE.PlaneGeometry(9.8, 1.25), new THREE.MeshBasicMaterial({ map: t, side: THREE.DoubleSide })); b.position.y = 5.5; b.rotation.y = Math.atan2(nz, -nx); g.add(b);
    g.position.set(p[0], y, p[1]); return g;
  };
  out.push(mk(r.start + r.kom.a, 'START KLIM · ' + r.name.toUpperCase(), '#0b1620'));
  out.push(mk(r.start + r.kom.b, 'TOP · ' + Math.round(r.kom.top) + ' M', '#ef3b4f'));
  return out;
}

/* ---------- echte stad ---------- */
// Geparkeerde auto's, voetgangers op de stoep en graspollen in de berm (per vak, zodat verre vakken wegvallen)
const carGeo = (() => {
  // zijprofiel van een hatchback, uitgetrokken over de breedte, met afgeronde randen
  const prof = (pts, w, bev) => { const sh = new THREE.Shape(); pts.forEach(([z, y], i) => i ? sh.lineTo(z, y) : sh.moveTo(z, y)); const g = new THREE.ExtrudeGeometry(sh, { depth: w - bev * 2, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: 3, curveSegments: 6 }); g.translate(0, 0, -(w - bev * 2) / 2); g.rotateY(Math.PI / 2); return g; };
  // naar boven toe smaller (tumblehome), zodat het geen doos meer is
  const taper = (g, y0, k) => { const a = g.attributes.position; for (let i = 0; i < a.count; i++) { const y = a.getY(i); if (y > y0) a.setX(i, a.getX(i) * (1 - (y - y0) * k)); } g.computeVertexNormals(); return g; };
  const body = taper(prof([[-2.05, .3], [2.08, .3], [2.12, .5], [2.06, .66], [1.85, .78], [1.0, .87], [-1.6, .9], [-2.02, .86], [-2.08, .6]], 1.76, .12), .55, .22);
  const cab = taper(prof([[.98, .86], [.3, 1.3], [-1.3, 1.33], [-1.8, .9]], 1.62, .08), .86, .5);
  const wheel = mergeGeometries([new THREE.CylinderGeometry(.32, .32, .22, 16).rotateZ(Math.PI / 2), new THREE.CylinderGeometry(.19, .19, .235, 10).rotateZ(Math.PI / 2)].map(g => g.toNonIndexed()));
  // achterlichten, nummerplaat, koplampen en grille als dunne plaatjes
  const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
  const tail = mergeGeometries([box(.34, .12, .06, .6, .7, -2.16), box(.34, .12, .06, -.6, .7, -2.16)]);
  const head = mergeGeometries([box(.36, .11, .06, .58, .62, 2.17), box(.36, .11, .06, -.58, .62, 2.17)]);
  const plate = mergeGeometries([box(.52, .12, .03, 0, .5, -2.19), box(.52, .12, .03, 0, .42, 2.21)]);
  const trim = mergeGeometries([box(1.62, .12, .08, 0, .37, -2.15), box(1.62, .12, .08, 0, .37, 2.16), box(.7, .14, .04, 0, .52, 2.19)]);
  return { body, cab, wheel, tail, head, plate, trim };
})();
const personGeo = (() => {
  const b = new THREE.CapsuleGeometry(.19, .52, 4, 10); b.scale(1, 1, .7); b.translate(0, 1.12, 0);
  const lg = new THREE.CapsuleGeometry(.075, .72, 3, 6); lg.translate(0, .45, 0);
  const arm = mergeGeometries([new THREE.CapsuleGeometry(.055, .55, 3, 6).translate(.25, 1.08, 0), new THREE.CapsuleGeometry(.055, .55, 3, 6).translate(-.25, 1.08, 0)]);
  const h = mergeGeometries([new THREE.SphereGeometry(.11, 12, 10).scale(1, 1.15, 1.05).translate(0, 1.66, 0), new THREE.CylinderGeometry(.05, .055, .1, 6).translate(0, 1.52, 0)].map(g => g.toNonIndexed()));
  const hair = new THREE.SphereGeometry(.118, 12, 8, 0, Math.PI * 2, 0, Math.PI * .55).scale(1, 1.1, 1.08).translate(0, 1.68, -.008);
  return { b, lg, h, arm, hair };
})();
const tuftGeo = (() => { const gs = []; for (let i = 0; i < 3; i++) { const p = new THREE.PlaneGeometry(.5, .45); p.translate(0, .22, 0); p.rotateY(i * Math.PI / 3); gs.push(p); } return mergeGeometries(gs); })();
const tuftMat = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide, alphaTest: .5, map: canvasTex(64, 64, (x, w, h) => { x.clearRect(0, 0, w, h); for (let i = 0; i < 26; i++) { const bx = 4 + Math.random() * 56, lean = (Math.random() - .5) * 18; x.strokeStyle = `hsl(${85 + Math.random() * 25},${45 + Math.random() * 20}%,${28 + Math.random() * 18}%)`; x.lineWidth = 2 + Math.random() * 2; x.beginPath(); x.moveTo(bx, h); x.quadraticCurveTo(bx + lean * .3, h * .5, bx + lean, 6 + Math.random() * 20); x.stroke(); } }, false) });
function addStreetLife(w, r, um, isBuilt) {
  const CS = 300, groups = new Map(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(1, 1, 1), P = new THREE.Vector3(), E = new THREE.Euler(), col = new THREE.Color();
  const bucket = (x, z) => { const k = Math.floor(x / CS) + ',' + Math.floor(z / CS); if (!groups.has(k)) groups.set(k, { cx: (Math.floor(x / CS) + .5) * CS, cz: (Math.floor(z / CS) + .5) * CS, car: [], ppl: [], tuft: [] }); return groups.get(k); };
  const step = r.len / r.N;
  for (let s = 0; s < r.len; s += 1.5) {
    const i = Math.floor(s / step) % r.N, p = r.pts[i], q = r.pts[(i + 2) % r.N], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    const nx = -(q[1] - p[1]) / l, nz = (q[0] - p[0]) / l, yaw = Math.atan2(q[0] - p[0], q[1] - p[1]), y = r.h[i];
    for (const side of [1, -1]) {
      if (um[i]) {
        if (s % 15 === 0 && rnd() < .3) { const o = 2.75; bucket(p[0], p[1]).car.push([p[0] + nx * o * side, y + .18, p[1] + nz * o * side, yaw + (rnd() < .5 ? 0 : Math.PI) * 0]); }
        if (s % 6 === 0 && rnd() < .12) { const o = 3.6 + .6 + rnd() * 1.3; bucket(p[0], p[1]).ppl.push([p[0] + nx * o * side, y + .18, p[1] + nz * o * side, yaw + (rnd() < .5 ? 0 : Math.PI) + (rnd() - .5) * .6]); }
      } else for (let n = 0; n < 2; n++) {
        const o = 3.7 + rnd() * rnd() * 5, x = p[0] + nx * o * side, z = p[1] + nz * o * side;
        if (!isBuilt(x, z) && r.city?.biome !== 'alpen') bucket(p[0], p[1]).tuft.push([x, (r.groundAt ? r.groundAt(x, z) : y) - .05, z, rnd() * 6.28, .35 + rnd() * .4]);
      }
    }
  }
  const carCols = [0xe8e8e8, 0x1d1f22, 0x8a9096, 0x7d0f1a, 0x1c3d6e, 0xc9c9c9, 0x3b4d3a, 0xffffff, 0x5a5f66];
  const clothes = [0x2b3a55, 0x8b2e2e, 0x3d5a3c, 0xc7a35a, 0x222222, 0xdedede, 0xffd400, 0x0a3d91, 0x6b4a8a];
  const tailM = new THREE.MeshLambertMaterial({ color: 0x8a0e0e, emissive: 0x5a0000 }), headM = new THREE.MeshStandardMaterial({ color: 0xdfe6ec, roughness: .15, metalness: .3, envMap: envTex }), plateM = new THREE.MeshLambertMaterial({ color: 0xf2f2f2 }), trimM = new THREE.MeshLambertMaterial({ color: 0x1b1c1f });
  const bodyM = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .3, metalness: .55, envMap: envTex, envMapIntensity: 1.1 }), glassM = new THREE.MeshStandardMaterial({ color: 0x1a222b, roughness: .1, metalness: .6, envMap: envTex }), tireM = new THREE.MeshLambertMaterial({ color: 0x15161a });
  const pM = new THREE.MeshLambertMaterial({ color: 0xffffff }), legM = new THREE.MeshLambertMaterial({ color: 0xffffff }), skinM = new THREE.MeshLambertMaterial({ color: 0xffffff }), hairM = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const skins = [0xe0b394, 0xd9a27c, 0xc68863, 0x8d5a3b, 0xf0c9a8, 0x5c3a24], hairs = [0x2a1d14, 0x4a3020, 0x8a6a3a, 0xc9b28a, 0x111111, 0x7d7d7d], pants = [0x23272e, 0x2c3e5c, 0x3e3a33, 0x55585e, 0x1c2433];
  for (const gr of groups.values()) {
    const g = new THREE.Group(); g.userData.c = [gr.cx, gr.cz];
    if (gr.car.length) {
      const n = gr.car.length, b = new THREE.InstancedMesh(carGeo.body, bodyM, n), c = new THREE.InstancedMesh(carGeo.cab, glassM, n), wh = new THREE.InstancedMesh(carGeo.wheel, tireM, n * 4);
      const extra = [[carGeo.tail, tailM], [carGeo.head, headM], [carGeo.plate, plateM], [carGeo.trim, trimM]].map(([geo, mat]) => new THREE.InstancedMesh(geo, mat, n));
      gr.car.forEach(([x, y, z, yaw], k) => {
        E.set(0, yaw, 0); Q.setFromEuler(E); P.set(x, y, z); M.compose(P, Q, S); b.setMatrixAt(k, M); c.setMatrixAt(k, M); for (const e of extra) e.setMatrixAt(k, M); b.setColorAt(k, col.setHex(carCols[Math.floor(rnd() * carCols.length)]));
        [[.8, 1.35], [-.8, 1.35], [.8, -1.35], [-.8, -1.35]].forEach(([ox, oz], j) => { P.set(x + Math.cos(yaw) * ox + Math.sin(yaw) * oz, y + .32, z - Math.sin(yaw) * ox + Math.cos(yaw) * oz); M.compose(P, Q, S); wh.setMatrixAt(k * 4 + j, M); });
      });
      b.castShadow = c.castShadow = true; g.add(b, c, wh, ...extra);
    }
    if (gr.ppl.length) {
      const n = gr.ppl.length, b = new THREE.InstancedMesh(personGeo.b, pM, n), lg = new THREE.InstancedMesh(personGeo.lg, legM, n * 2), h = new THREE.InstancedMesh(personGeo.h, skinM, n), ar = new THREE.InstancedMesh(personGeo.arm, pM, n), hr = new THREE.InstancedMesh(personGeo.hair, hairM, n);
      gr.ppl.forEach(([x, y, z, yaw], k) => {
        E.set(0, yaw, 0); Q.setFromEuler(E); P.set(x, y, z); S.set(1, .9 + rnd() * .2, 1); M.compose(P, Q, S); b.setMatrixAt(k, M); h.setMatrixAt(k, M); ar.setMatrixAt(k, M); hr.setMatrixAt(k, M); col.setHex(clothes[Math.floor(rnd() * clothes.length)]); b.setColorAt(k, col); ar.setColorAt(k, col); h.setColorAt(k, col.setHex(skins[Math.floor(rnd() * skins.length)])); hr.setColorAt(k, col.setHex(hairs[Math.floor(rnd() * hairs.length)])); lg.setColorAt(k * 2, col.setHex(pants[k % pants.length])); lg.setColorAt(k * 2 + 1, col);
        for (const sd of [1, -1]) { const st = (rnd() - .5) * .5; E.set(st * sd, yaw, 0); Q.setFromEuler(E); P.set(x + Math.cos(yaw) * .1 * sd, y, z - Math.sin(yaw) * .1 * sd); M.compose(P, Q, S); lg.setMatrixAt(k * 2 + (sd > 0 ? 0 : 1), M); }
        S.set(1, 1, 1);
      });
      b.castShadow = ar.castShadow = true; g.add(b, lg, h, ar, hr);
    }
    if (gr.tuft.length) {
      const t = new THREE.InstancedMesh(tuftGeo, tuftMat, gr.tuft.length);
      gr.tuft.forEach(([x, y, z, a, sc], k) => { E.set(0, a, 0); Q.setFromEuler(E); P.set(x, y, z); S.set(sc, sc * (.8 + rnd() * .5), sc); M.compose(P, Q, S); t.setMatrixAt(k, M); t.setColorAt(k, col.setHSL(.22 + rnd() * .04, .5, .62 + rnd() * .18)); });
      S.set(1, 1, 1); g.add(t);
    }
    w.add(g); (w.userData.chunks ||= []).push(g);
  }
}

// Akkers: een lappendeken van percelen met ploegvoren, berekend in de shader
const fieldMat = new THREE.MeshLambertMaterial({ vertexColors: true, map: groundTex });
fieldMat.onBeforeCompile = sh => {
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float rur; varying float vRur; varying vec2 vWp;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRur = rur; vWp = (modelMatrix * vec4(position, 1.)).xz;');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
    varying float vRur; varying vec2 vWp;
    float fh(vec2 p){return fract(sin(dot(p,vec2(41.3,289.1)))*45758.5);}
    vec3 crop(float k){ return k<.15?vec3(.7,.58,.26):k<.35?vec3(.22,.42,.12):k<.5?vec3(.38,.26,.17):k<.75?vec3(.3,.5,.17):k<.88?vec3(.34,.47,.14):vec3(.58,.5,.27); }`)
    .replace('#include <color_fragment>', `#include <color_fragment>
    if (vRur > .01) {
      float an = .42; mat2 R = mat2(cos(an), -sin(an), sin(an), cos(an)); vec2 q = R * vWp;
      vec2 cs = vec2(95., 170.); float row = floor(q.y / cs.y); q.x += fh(vec2(row, 3.)) * cs.x;
      vec2 id = floor(q / cs), f = fract(q / cs);
      float k = fh(id), dir = fh(id + 7.) > .5 ? q.x : q.y;
      vec3 cc = crop(k);
      float fw = fwidth(dir) * .6, st = sin(dir * 1.6); float furrow = 1. - .14 * smoothstep(-.3, .3, st) * (1. - smoothstep(.3, 1.2, fw));
      cc *= furrow * (.85 + .3 * fh(id + 2.));
      float edge = min(min(f.x, 1. - f.x) * cs.x, min(f.y, 1. - f.y) * cs.y);
      cc = mix(vec3(.3, .48, .2), cc, smoothstep(1.5, 3.5, edge));
      diffuseColor.rgb = mix(diffuseColor.rgb, cc * (.62 + .45 * texture2D(map, vMapUv).g), clamp(vRur, 0., 1.) * .9);
    }`);
};
// weerstation op de top van de Mont Ventoux (44,1741 N 5,2789 O)
function summitTower(d, r) {
  const [la0, lo0] = d.o, KX = 111320 * Math.cos(la0 * Math.PI / 180); let x = (5.27894 - lo0) * KX, z = -(44.17405 - la0) * 110574;
  { const [q, bi] = r.nearest(x, z, 40); if (bi >= 0 && q < 32) { const p = r.pts[bi]; let dx = x - p[0], dz = z - p[1]; const l = Math.hypot(dx, dz); if (l < .1) { dx = 0; dz = -1; } else { dx /= l; dz /= l; } x = p[0] + dx * 32; z = p[1] + dz * 32; } }
  let y = 0; { const G = d.grid, i = Math.round((x - G.x0) / G.s), j = Math.round((z - G.z0) / G.s); y = G.h[Math.max(0, Math.min(G.nz - 1, j)) * G.nx + Math.max(0, Math.min(G.nx - 1, i))]; }
  const g = new THREE.Group(), white = new THREE.MeshLambertMaterial({ color: 0xf2f1ec }), red = new THREE.MeshLambertMaterial({ color: 0xd8262c });
  const base = new THREE.Mesh(new THREE.BoxGeometry(34, 12, 18), white); base.position.y = 6; g.add(base);
  const t1 = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 5, 26, 16), white); t1.position.set(4, 25, 0); g.add(t1);
  for (let k = 0; k < 5; k++) { const s = new THREE.Mesh(new THREE.CylinderGeometry(2.2 - k * .3, 2.4 - k * .3, 5, 12), k % 2 ? white : red); s.position.set(4, 40.5 + k * 5, 0); g.add(s); }
  const ant = new THREE.Mesh(new THREE.CylinderGeometry(.25, .35, 16, 6), red); ant.position.set(4, 71, 0); g.add(ant);
  g.traverse(o => { o.castShadow = o.receiveShadow = true; });
  g.position.set(x, y - 2, z); return g;
}
// Rasters met hoogtes als base64 uint16 (decimeter); 65535 = geen fijne data (buiten de gang rond de weg)
function decodeGrid(G) {
  if (G && G.hb && !G.h) { const b = atob(G.hb), n = b.length >> 1, h = new Float32Array(n); for (let i = 0; i < n; i++) { const v = b.charCodeAt(2 * i) | b.charCodeAt(2 * i + 1) << 8; h[i] = v === 65535 ? NaN : v / 10; } G.h = h; }
  return G;
}
// Echte bergen (biome 'alpen'): grond, rots en sneeuw op hoogte en helling
const cForest = new THREE.Color(0x2f4a26), cMeadow = new THREE.Color(0x6f8a45), cAlpMd = new THREE.Color(0x8c9256), cRock = new THREE.Color(0x857f76), cScree = new THREE.Color(0xa39d92), cSnow = new THREE.Color(0xeef2f5);
function alpColor(out, x, y, z, slope) {
  const n = (Math.sin(x * .021) * Math.cos(z * .017) + 1) / 2, v = Math.sin(x * .0037 + z * .0051) * 80;
  out.copy(cForest).lerp(cMeadow, .35 + n * .3);
  if (y > 1900 + v) out.lerp(cAlpMd, Math.min(1, (y - 1900 - v) / 300));
  if (y > 2350 + v) out.lerp(cScree, Math.min(1, (y - 2350 - v) / 250));
  out.lerp(cRock, Math.min(1, Math.max(0, (slope - .75) / .5)) * (y > 1500 ? 1 : .6));
  if (y > 2950 + v * 1.5 && slope < 1.1) out.lerp(cSnow, Math.min(1, (y - 2950 - v * 1.5) / 180));
  return out;
}
// Naaldbomen (spar/lork): drie gekruiste kaarten met een getekende spar (doorzichtig), goedkoop en natuurlijk van ver en dichtbij
const spruceTex = (() => {
  const W = 256, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
  let sd = 4242; const r = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  x.clearRect(0, 0, W, H);
  x.strokeStyle = '#3b2a1e'; x.lineWidth = 7; x.beginPath(); x.moveTo(W / 2, H); x.lineTo(W / 2, 24); x.stroke(); // stam
  // takken van onder naar boven: hangend, onregelmatig, steeds korter; elke tak een waaier naaldjes
  for (let y = H - 34; y > 14; y -= 5 + r() * 4) {
    const t = (H - y) / H, len = (1 - t) * W * .46 * (.75 + r() * .4) + 6;
    for (const side of [-1, 1]) {
      if (r() < .12) continue;
      const droop = 10 + (1 - t) * 26, ex = W / 2 + side * len, ey = y + droop * (.6 + r() * .6);
      for (let k = 0; k < 26; k++) {
        const a = r(), px = W / 2 + (ex - W / 2) * a, py = y + (ey - y) * a * a, L = 5 + r() * 9 * (1 - a * .4);
        const g = 38 + r() * 34, rr = 22 + r() * 18, b = 24 + r() * 20, l = .55 + r() * .45;
        x.strokeStyle = `rgb(${rr * l | 0},${g * l | 0},${b * l | 0})`; x.lineWidth = 1.6 + r() * 1.6;
        x.beginPath(); x.moveTo(px, py); x.lineTo(px + (r() - .5) * L, py + L * (.4 + r() * .6)); x.stroke();
      }
    }
  }
  // lichtere toppen van de takken (zon van boven)
  x.globalCompositeOperation = 'source-atop'; const gr = x.createLinearGradient(0, 0, W, 0);
  gr.addColorStop(0, 'rgba(0,0,0,.25)'); gr.addColorStop(.45, 'rgba(120,150,90,.12)'); gr.addColorStop(1, 'rgba(0,0,0,.3)'); x.fillStyle = gr; x.fillRect(0, 0, W, H);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
})();
const spruceGeo = (() => { const p = []; for (let k = 0; k < 3; k++) { const g = new THREE.PlaneGeometry(.46, 1); g.translate(0, .5, 0); g.rotateY(k * Math.PI / 3); p.push(g); } const m = mergeGeometries(p); const n = m.attributes.normal; for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0); return m; })();
const spruceMat = new THREE.MeshLambertMaterial({ map: spruceTex, alphaTest: .45, side: THREE.DoubleSide });
function coniferSet(max) {
  const crown = new THREE.InstancedMesh(spruceGeo, spruceMat, max);
  crown.castShadow = true; crown.receiveShadow = true; crown.count = 0;
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3(), E = new THREE.Euler(), col = new THREE.Color();
  return {
    meshes: [crown],
    add(x, y, z, h) {
      const k = crown.count; if (k >= max) return;
      E.set(0, rnd() * 6.28, 0); Q.setFromEuler(E); const w = h * (.85 + rnd() * .35);
      S.set(w, h, w); P.set(x, y - .3, z); M.compose(P, Q, S); crown.setMatrixAt(k, M);
      if (rnd() < .14) col.setRGB(1.25, 1.3, .95); else col.setRGB(.85 + rnd() * .3, .9 + rnd() * .25, .85 + rnd() * .2); // lorken lichter
      crown.setColorAt(k, col); crown.count = k + 1;
    },
  };
}
// Stenen paaltje met het nummer van de haarspeldbocht (zoals op de Stelvio)
const hpTex = {};
function hairpinSign(n) {
  const tex = hpTex[n] ||= canvasTex(128, 160, (x, w, h) => {
    x.fillStyle = '#f3f1ea'; x.fillRect(0, 0, w, h); x.strokeStyle = '#2b2b2b'; x.lineWidth = 6; x.strokeRect(6, 6, w - 12, h - 12);
    x.fillStyle = '#2b2b2b'; x.textAlign = 'center'; x.font = 'bold 20px sans-serif'; x.fillText('TORNANTE', w / 2, 38);
    x.font = 'bold 84px sans-serif'; x.fillText(String(n), w / 2, 128);
  }, false);
  const g = new THREE.Group();
  const post = new THREE.Mesh(new THREE.BoxGeometry(.5, 1.1, .3), new THREE.MeshLambertMaterial({ color: 0xd9d5cb })); post.position.y = .55; g.add(post);
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(.62, .78), new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide })); plate.position.set(0, 1.25, .16); g.add(plate);
  const back = new THREE.Mesh(new THREE.BoxGeometry(.66, .82, .06), new THREE.MeshLambertMaterial({ color: 0xbdb8ad })); back.position.set(0, 1.25, .11); g.add(back);
  g.traverse(o => { o.castShadow = true; }); return g;
}
// Stenen keermuren langs bergwegen: van de wegrand tot op het terrein, met een lage borstwering waar het steil wegvalt
const rubbleTex = canvasTex(256, 256, (x, w, h) => { // onregelmatige grijze breuksteen met donkere voegen
  x.fillStyle = '#6b665e'; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 300; i++) {
    const cx = rnd() * w, cy = rnd() * h, rx = 7 + rnd() * 16, ry = 5 + rnd() * 9, g = 150 + rnd() * 60, tint = rnd() * 14;
    for (const [ox, oy] of [[0, 0], [w, 0], [-w, 0], [0, h], [0, -h]]) {
      x.fillStyle = `rgb(${g + tint | 0},${g + tint * .6 | 0},${g - 6 | 0})`; x.beginPath();
      for (let k = 0; k < 7; k++) { const a = k / 7 * 6.283, q = .75 + rnd() * .3; x.lineTo(cx + ox + Math.cos(a) * rx * q, cy + oy + Math.sin(a) * ry * q); } x.fill();
    }
  }
  speckle(x, w, h, 2500, ['rgba(0,0,0,.18)', 'rgba(255,255,255,.12)', 'rgba(90,110,60,.25)'], 1.5);
});
const wallStoneMat = PBR ? new THREE.MeshStandardMaterial({ color: 0xd8d3ca, map: rubbleTex, roughness: .97, side: THREE.DoubleSide }) : new THREE.MeshLambertMaterial({ color: 0xd8d3ca, map: rubbleTex, side: THREE.DoubleSide });
function roadWalls(r, th, to, W = 3.75) {
  const v = [], uv = [], idx = []; let n = 0;
  const quad = (ax, ay0, ay1, az, bx, by0, by1, bz, u0, u1) => { v.push(ax, ay0, az, ax, ay1, az, bx, by0, bz, bx, by1, bz); uv.push(u0, ay0 / 3, u0, ay1 / 3, u1, by0 / 3, u1, by1 / 3); idx.push(n, n + 2, n + 1, n + 1, n + 2, n + 3); n += 4; };
  for (const side of [1, -1]) {
    let prev = null;
    for (let i = 0; i <= to; i += 2) {
      const p = r.pts[i % r.N], q = r.pts[(i + 1) % r.N], o = r.pts[(i - 1 + r.N) % r.N], dx = q[0] - o[0], dz = q[1] - o[1], l = Math.hypot(dx, dz) || 1;
      const nx = -dz / l * side, nz = dx / l * side, x = p[0] + nx * W, z = p[1] + nz * W, y = r.h[i % r.N] + .18, g = th(x, z), g2 = th(x + nx * 4, z + nz * 4);
      const cur = { x, z, top: y, bot: Math.min(y, g - .4), par: g2 < y - 2.2 ? y + .75 : y, u: r.s[i % r.N] / 3 };
      if (prev) {
        if (prev.bot < prev.top - .05 || cur.bot < cur.top - .05) quad(prev.x, prev.bot, prev.top, prev.z, cur.x, cur.bot, cur.top, cur.z, prev.u, cur.u);
        if (prev.par > prev.top && cur.par > cur.top) { // borstwering: buitenkant, bovenkant, binnenkant
          const ix = nx * .45, iz = nz * .45;
          quad(prev.x + ix, prev.top - .3, prev.par, prev.z + iz, cur.x + ix, cur.top - .3, cur.par, cur.z + iz, prev.u, cur.u);
          quad(prev.x, prev.top, prev.par, prev.z, cur.x, cur.top, cur.par, cur.z, prev.u, cur.u);
          v.push(prev.x, prev.par, prev.z, prev.x + ix, prev.par, prev.z + iz, cur.x, cur.par, cur.z, cur.x + ix, cur.par, cur.z + iz); uv.push(0, 0, .2, 0, 0, 1, .2, 1); idx.push(n, n + 1, n + 2, n + 1, n + 3, n + 2); n += 4;
        }
      }
      prev = cur;
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, wallStoneMat); m.castShadow = m.receiveShadow = true; return m;
}
// Bergweg: berm van grind en aarde die naar het terrein uitloopt (doorzichtig naar buiten)
const shoulderTex = canvasTex(64, 128, (x, w, h) => {
  const id = x.createImageData(w, h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const t = i / (w - 1), n = Math.random(), g = 95 + n * 70, k = (j * w + i) * 4;
    id.data[k] = g + 8; id.data[k + 1] = g + 2; id.data[k + 2] = g - 10;
    id.data[k + 3] = 255 * Math.max(0, Math.min(1, (1 - t) * 1.6 - (Math.random() < .25 ? .35 * t : 0)));
  }
  x.putImageData(id, 0, 0);
});
function shoulders(r, th, to) {
  const v = [], uv = [], idx = []; let n = 0;
  for (const side of [1, -1]) for (let i = 0; i <= to; i += 2) {
    const p = r.pts[i % r.N], q = r.pts[(i + 1) % r.N], o = r.pts[(i - 1 + r.N) % r.N], dx = q[0] - o[0], dz = q[1] - o[1], l = Math.hypot(dx, dz) || 1;
    const nx = -dz / l * side, nz = dx / l * side, y = r.h[i % r.N] + .17, a = 3.55, b = 3.55 + 1.3 + ((i * 7919) % 13) / 13 * .6;
    const xo = p[0] + nx * b, zo = p[1] + nz * b;
    v.push(p[0] + nx * a, y, p[1] + nz * a, xo, Math.min(y, th(xo, zo) + .3), zo); uv.push(0, r.s[i % r.N] / 4, 1, r.s[i % r.N] / 4);
    if (i) idx.push(n - 2, n - 1, n, n - 1, n + 1, n); n += 2;
    if (i + 2 > to) n += 0;
  }
  // de tweede kant begint een nieuwe strook: de verbindende driehoeken tussen beide kanten weglaten
  const half = (Math.floor(to / 2) + 1) * 2, keep = [];
  for (let k = 0; k < idx.length; k += 6) { const a = idx[k]; if (a === half - 2) continue; keep.push(...idx.slice(k, k + 6)); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(keep); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: shoulderTex, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 })); m.receiveShadow = true; m.renderOrder = 3; return m;
}
// Gras langs de bergweg: smalle kaarten met halmen in gedempte alpenkleuren, alleen op flauwe hellingen onder de rotsgrens
const alpGrassTex = canvasTex(128, 64, (x, w, h) => {
  x.clearRect(0, 0, w, h);
  for (let i = 0; i < 140; i++) {
    const bx = Math.random() * w, lean = (Math.random() - .5) * 14, hh = h * (.35 + Math.random() * .6), dry = Math.random();
    x.strokeStyle = dry < .35 ? `hsl(${48 + Math.random() * 10},${28 + Math.random() * 15}%,${45 + Math.random() * 15}%)` : `hsl(${70 + Math.random() * 25},${25 + Math.random() * 18}%,${26 + Math.random() * 16}%)`;
    x.lineWidth = 1 + Math.random() * 1.4; x.beginPath(); x.moveTo(bx, h); x.quadraticCurveTo(bx + lean * .3, h - hh * .5, bx + lean, h - hh); x.stroke();
  }
}, false);
const alpGrassGeo = (() => { const p = []; for (let k = 0; k < 2; k++) { const g = new THREE.PlaneGeometry(.9, .42); g.translate(0, .21, 0); g.rotateY(k * Math.PI / 2); p.push(g); } const m = mergeGeometries(p); const n = m.attributes.normal; for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0); return m; })();
function alpGrass(r, th, to, isBuilt, max) {
  const mesh = new THREE.InstancedMesh(alpGrassGeo, new THREE.MeshLambertMaterial({ map: alpGrassTex, alphaTest: .4, side: THREE.DoubleSide }), max);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3(), E = new THREE.Euler(), col = new THREE.Color(); let k = 0;
  for (let t = 0; t < max * 4 && k < max; t++) {
    const i = Math.floor(rnd() * to), p = r.pts[i], q = r.pts[(i + 1) % r.N], dx = q[0] - p[0], dz = q[1] - p[1], l = Math.hypot(dx, dz) || 1, side = rnd() < .5 ? 1 : -1;
    const off = 4.6 + Math.pow(rnd(), 2) * 14, x = p[0] - dz / l * off * side, z = p[1] + dx / l * off * side;
    if (isBuilt(x, z) || r.nearest(x, z, 6)[0] < 4.3) continue;
    const y = th(x, z), sl = Math.hypot(th(x + 2, z) - th(x - 2, z), th(x, z + 2) - th(x, z - 2)) / 4;
    if (sl > 1 || y > 2500 + rnd() * 150) continue;
    E.set(0, rnd() * 3.14, 0); Q.setFromEuler(E); const sc = .7 + rnd() * .8; S.set(sc, sc * (.7 + rnd() * .6), sc); P.set(x, y + .12, z); M.compose(P, Q, S); mesh.setMatrixAt(k, M);
    col.setRGB(.8 + rnd() * .3, .8 + rnd() * .25, .75 + rnd() * .2); mesh.setColorAt(k, col); k++;
  }
  mesh.count = k; mesh.receiveShadow = true; return mesh;
}
export function buildCity(r) {
  const w = clearWorld(); seed = 777;
  const d = r.city, G = decodeGrid(d.grid), free = !!d.free, berg = d.biome === 'berg', alp = d.biome === 'alpen', FG = decodeGrid(d.far);
  const drawTo = d.drawTo || r.N; // heen-en-terugroutes: de weg maar één keer tekenen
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
  const H = G.h.slice(), fIn = alp ? 5 : Math.max(12, G.s * .8), fRamp = alp ? 16 : Math.max(28, G.s * 1.6); // bergen: smal, anders worden gestapelde haarspeldbochten muren
  if (!free) for (let j = 0; j < G.nz; j++) for (let i = 0; i < G.nx; i++) {
    const x = G.x0 + i * G.s, z = G.z0 + j * G.s; if (H[j * G.nx + i] !== H[j * G.nx + i]) continue; const [q, bi] = r.nearest(x, z, fIn + fRamp);
    if (bi >= 0) { const t = Math.min(1, Math.max(0, (q - fIn) / fRamp)); H[j * G.nx + i] = r.h[bi] - .35 + (H[j * G.nx + i] - r.h[bi] + .35) * t; }
  }
  if (alp && !free) { // de weg uitgraven: het terreinnet mag nergens boven het asfalt uitkomen (ook niet midden in een driehoek)
    for (let pass = 0; pass < 3; pass++) { const need = new Float32Array(H.length); for (let k = 0; k < drawTo; k++) {
      const p = r.pts[k], q = r.pts[(k + 1) % r.N], dx = q[0] - p[0], dz = q[1] - p[1], l = Math.hypot(dx, dz) || 1, top = r.h[k] - .3;
      for (const o of [-4.2, -2, 0, 2, 4.2]) {
        const x = p[0] - dz / l * o, z = p[1] + dx / l * o, fx = (x - G.x0) / G.s, fz = (z - G.z0) / G.s, i = Math.floor(fx), j = Math.floor(fz);
        if (i < 0 || j < 0 || i >= G.nx - 1 || j >= G.nz - 1) continue;
        const a = fx - i, b = fz - j, t = a + b < 1 ? [j * G.nx + i, j * G.nx + i + 1, (j + 1) * G.nx + i] : [(j + 1) * G.nx + i + 1, (j + 1) * G.nx + i, j * G.nx + i + 1];
        const y = a + b < 1 ? H[t[0]] + a * (H[t[1]] - H[t[0]]) + b * (H[t[2]] - H[t[0]]) : H[t[0]] + (1 - a) * (H[t[1]] - H[t[0]]) + (1 - b) * (H[t[2]] - H[t[0]]);
        if (y > top) for (const n of t) need[n] = Math.max(need[n], y - top);
      }
    } for (let n = 0; n < H.length; n++) H[n] -= need[n]; }
  }
  const farTh = FG ? (x, z) => {
    const fx = Math.min(FG.nx - 1.001, Math.max(0, (x - FG.x0) / FG.s)), fz = Math.min(FG.nz - 1.001, Math.max(0, (z - FG.z0) / FG.s));
    const i = Math.floor(fx), j = Math.floor(fz), a = fx - i, b = fz - j, v = (ii, jj) => FG.h[jj * FG.nx + ii];
    if (a + b < 1) return v(i, j) + a * (v(i + 1, j) - v(i, j)) + b * (v(i, j + 1) - v(i, j));
    return v(i + 1, j + 1) + (1 - a) * (v(i, j + 1) - v(i + 1, j + 1)) + (1 - b) * (v(i + 1, j) - v(i + 1, j + 1));
  } : () => 0;
  const th = (x, z) => {
    const fx = Math.min(G.nx - 1.001, Math.max(0, (x - G.x0) / G.s)), fz = Math.min(G.nz - 1.001, Math.max(0, (z - G.z0) / G.s));
    const i = Math.floor(fx), j = Math.floor(fz), a = fx - i, b = fz - j, v = (ii, jj) => H[jj * G.nx + ii];
    if (FG && (x < G.x0 || z < G.z0 || x > G.x0 + (G.nx - 1) * G.s || z > G.z0 + (G.nz - 1) * G.s)) return farTh(x, z);
    if (FG) { const h = a + b < 1 ? v(i, j) + v(i + 1, j) + v(i, j + 1) : v(i + 1, j + 1) + v(i, j + 1) + v(i + 1, j); if (h !== h) return farTh(x, z); }
    // zelfde driehoeken als het terreinnet (diagonaal van (i+1,j) naar (i,j+1)), zodat alles exact op de grond staat
    if (a + b < 1) return v(i, j) + a * (v(i + 1, j) - v(i, j)) + b * (v(i, j + 1) - v(i, j));
    return v(i + 1, j + 1) + (1 - a) * (v(i, j + 1) - v(i + 1, j + 1)) + (1 - b) * (v(i + 1, j) - v(i + 1, j + 1));
  };
  r.th = th;
  if (FG) { // voor de luchtfoto's: grof reliëf en waar het fijne raster geldt
    r.farTh = farTh;
    r.fineOk = (x, z) => { const i = Math.round((x - G.x0) / G.s), j = Math.round((z - G.z0) / G.s); return i >= 0 && j >= 0 && i < G.nx && j < G.nz && H[j * G.nx + i] === H[j * G.nx + i]; };
  }
  r.groundAt = free ? th : (x, z) => { const [q, bi] = r.nearest(x, z, 6); return bi >= 0 && q < 5.5 ? r.h[bi] : th(x, z); };
  {
    const v = [], c = [], uv = [], idx = [];
    const bergRock = new THREE.Color(), g1 = new THREE.Color(0x4d7f35), g2 = new THREE.Color(0x76a04c), pave = new THREE.Color(0xa7a197), tmp = new THREE.Color();
    // groen (boomgaard, park, sportveld) krijgt gras in plaats van akkers
    const green = new Set();
    for (const l of (d.landuse || [])) {
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const q of l.p) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); z0 = Math.min(z0, q[1]); z1 = Math.max(z1, q[1]); }
      for (let a = Math.floor(x0 / 20); a <= Math.floor(x1 / 20); a++) for (let b = Math.floor(z0 / 20); b <= Math.floor(z1 / 20); b++) if (pip((a + .5) * 20, (b + .5) * 20, l.p)) green.add(a + ',' + b);
    }
    const rur = [];
    for (let j = 0; j < G.nz; j++) for (let i = 0; i < G.nx; i++) {
      const x = G.x0 + i * G.s, z = G.z0 + j * G.s, hv = H[j * G.nx + i]; v.push(x, hv === hv ? hv : farTh(x, z) - 3, z); uv.push(x / 5, z / 5);
      if (alp) { // helling uit de buren (rots op steile wanden)
        const hx = H[j * G.nx + Math.min(G.nx - 1, i + 1)] - H[j * G.nx + Math.max(0, i - 1)], hz = H[Math.min(G.nz - 1, j + 1) * G.nx + i] - H[Math.max(0, j - 1) * G.nx + i];
        const sl = hx === hx && hz === hz ? Math.hypot(hx, hz) / (2 * G.s) : .5; alpColor(tmp, x, hv === hv ? hv : 0, z, sl);
        c.push(tmp.r, tmp.g, tmp.b); rur.push(0); continue;
      }
      let u = 0; const ci = Math.floor(x / 20), cj = Math.floor(z / 20);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (urban.has((ci + a) + ',' + (cj + b))) u++;
      tmp.copy(g1).lerp(g2, (Math.sin(x * .013) * Math.cos(z * .011) + 1) / 2).lerp(pave, Math.min(1, u / 4) * .92);
      if (berg) { // bos onderaan, kale witte kalksteen boven ~1500 m
        const hh = H[j * G.nx + i], k = Math.min(1, Math.max(0, (hh - 1380) / 220)), n = (Math.sin(x * .021) * Math.cos(z * .017) + 1) / 2;
        tmp.setRGB(.2 + n * .06, .3 + n * .07, .15).lerp(bergRock.setRGB(.7 + n * .06, .68 + n * .06, .63 + n * .05), k).lerp(pave, Math.min(1, u / 4) * .92);
        c.push(tmp.r, tmp.g, tmp.b); rur.push(0); continue;
      }
      c.push(tmp.r, tmp.g, tmp.b); rur.push(u ? 0 : green.has(ci + ',' + cj) ? .12 : 1);
    }
    for (let j = 0; j < G.nz - 1; j++) for (let i = 0; i < G.nx - 1; i++) {
      const a = j * G.nx + i, b = a + 1, e = a + G.nx, f = e + 1;
      if (FG) { const ok = k => H[k] === H[k]; if (ok(a) && ok(e) && ok(b)) idx.push(a, e, b); if (ok(b) && ok(e) && ok(f)) idx.push(b, e, f); }
      else idx.push(a, e, b, b, e, f);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('rur', new THREE.Float32BufferAttribute(rur, 1)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, fieldMat); m.receiveShadow = true; w.add(m);
    const far = new THREE.Mesh(new THREE.PlaneGeometry(30000, 30000).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x5f8c42 }));
    far.position.y = aMin(FG ? FG.h : G.h) - 4; w.add(far);
    if (FG) { // panorama: grof raster rond de fijne gang, iets lager zodat het fijne net altijd bovenligt
      const fv = [], fc = [], fi = [], fine = (x, z) => { const i = Math.round((x - G.x0) / G.s), j = Math.round((z - G.z0) / G.s); return i >= 0 && j >= 0 && i < G.nx && j < G.nz && H[j * G.nx + i] === H[j * G.nx + i]; };
      for (let j = 0; j < FG.nz; j++) for (let i = 0; i < FG.nx; i++) {
        const x = FG.x0 + i * FG.s, z = FG.z0 + j * FG.s, y = FG.h[j * FG.nx + i];
        const hx = FG.h[j * FG.nx + Math.min(FG.nx - 1, i + 1)] - FG.h[j * FG.nx + Math.max(0, i - 1)], hz = FG.h[Math.min(FG.nz - 1, j + 1) * FG.nx + i] - FG.h[Math.max(0, j - 1) * FG.nx + i];
        fv.push(x, y - 2.5, z); alpColor(tmp, x, y, z, Math.hypot(hx, hz) / (2 * FG.s)); fc.push(tmp.r, tmp.g, tmp.b);
      }
      for (let j = 0; j < FG.nz - 1; j++) for (let i = 0; i < FG.nx - 1; i++) {
        const x = FG.x0 + i * FG.s, z = FG.z0 + j * FG.s;
        if (fine(x, z) && fine(x + FG.s, z) && fine(x, z + FG.s) && fine(x + FG.s, z + FG.s) && fine(x + FG.s / 2, z + FG.s / 2)) continue;
        const a = j * FG.nx + i, b = a + 1, e = a + FG.nx, f = e + 1; fi.push(a, e, b, b, e, f);
      }
      const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.Float32BufferAttribute(fv, 3)); fg.setAttribute('color', new THREE.Float32BufferAttribute(fc, 3)); fg.setIndex(fi); fg.computeVertexNormals();
      const fm = new THREE.Mesh(fg, new THREE.MeshLambertMaterial({ vertexColors: true })); fm.receiveShadow = true; w.add(fm);
    }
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
    const m = new THREE.Mesh(g, roadMat(roadTex2, { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
    m.receiveShadow = true; w.add(m);
  }
  // Parcours + stoepen
  const urbanAt = (x, z) => { const ci = Math.floor(x / 20), cj = Math.floor(z / 20); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (urban.has((ci + a) + ',' + (cj + b))) return true; return false; };
  const raw = r.pts.map(p => urbanAt(p[0], p[1]) ? 1 : 0), um = raw.map((_, i) => { let m = 0; for (let k = -6; k <= 6; k++) m = Math.max(m, raw[(i + k + r.N) % r.N]); return m; });
  if (!free) {
    // asfalt en kasseien naast elkaar (niet over elkaar: dat geeft dieptegevechten)
    const cob = (d.cob || []).filter(c => c[1] > c[0]).sort((x, y) => x[0] - y[0]);
    let at = 0; for (const [a, b] of cob) { if (a > at) w.add(ribbon(r, 3.6, .18, roadTex, 12, at, a)); w.add(ribbon(r, 3.6, .18, cobTex, 1.9, a, b)); at = b; }
    w.add(ribbon(r, 3.6, .18, roadTex, 12, at, drawTo), sidewalks(r, 3.6, 2.2, .18, i => um[i] && i <= drawTo ? 2.2 : 0));
    if (alp) w.add(roadWalls(r, th, drawTo), shoulders(r, th, drawTo));
  }

  // Gebouwen: gevels met ramen, schuine daken bij kleine panden
  {
    const buf = () => ({ v: [], c: [], uv: [], idx: [], n: 0 });
    const chunks = new Map(), CS = 300; // gebouwen per vak van 300 m, zodat verre vakken niet getekend worden
    const chunk = (x, z) => { const k = Math.floor(x / CS) + ',' + Math.floor(z / CS); if (!chunks.has(k)) chunks.set(k, { brick: buf(), brick2: buf(), plaster: buf(), plaster2: buf(), stone: buf(), roof: buf(), shop: buf(), house: buf(), cx: (Math.floor(x / CS) + .5) * CS, cz: (Math.floor(z / CS) + .5) * CS }); return chunks.get(k); };
    const brickCols = [0xb4644a, 0xa85a42, 0xc07454, 0x9a5340, 0xb87a5c, 0x8f4e3c].map(h => new THREE.Color(h));
    const plasterCols = [0xefe9dc, 0xe4dccb, 0xd9d3c6, 0xf3efe6, 0xcfc6b3].map(h => new THREE.Color(h));
    const roofCols = [0x5b3a30, 0x3f4247, 0x6b3b2d, 0x34373c].map(h => new THREE.Color(h));
    const tmp = new THREE.Color(), tmp2 = new THREE.Color();
    // rechthoekige panden herkennen: kleinste omsluitende rechthoek langs een van de randen
    const gableBox = (p, A, fill) => {
      let best = null;
      for (let i = 0; i < p.length; i++) {
        const a = p[i], e = p[(i + 1) % p.length], L = Math.hypot(e[0] - a[0], e[1] - a[1]); if (L < 1) continue;
        const u = [(e[0] - a[0]) / L, (e[1] - a[1]) / L], v = [-u[1], u[0]];
        let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
        for (const q of p) { const du = (q[0] - a[0]) * u[0] + (q[1] - a[1]) * u[1], dv = (q[0] - a[0]) * v[0] + (q[1] - a[1]) * v[1]; u0 = Math.min(u0, du); u1 = Math.max(u1, du); v0 = Math.min(v0, dv); v1 = Math.max(v1, dv); }
        const ar = (u1 - u0) * (v1 - v0); if (!best || ar < best.ar) best = { ar, a, u, v, u0, u1, v0, v1 };
      }
      if (!best || A / best.ar < fill) return null;
      let { a, u, v, u0, u1, v0, v1 } = best; let lu = u1 - u0, lv = v1 - v0;
      if (lv > lu) { [u, v] = [v, [-u[0], -u[1]]]; [u0, u1, v0, v1] = [v0, v1, -u1, -u0]; [lu, lv] = [lv, lu]; }
      const vm = (v0 + v1) / 2, um = (u0 + u1) / 2, o = [a[0] + u[0] * um + v[0] * vm, a[1] + u[1] * um + v[1] * vm];
      return [o, u, v, lu, lv];
    };
    // Echte dakvorm uit LiDAR (tools/grb.py): r = [type, nokhoogte, nokrichting°]; het dak is het minimum van een paar vlakken
    // type 1 zadeldak, 2 schilddak, 3 lessenaarsdak. Vlak = [c, kx, kz]: y = c + kx*x + kz*z
    const roofPlanes = (p, r, top) => {
      const a = r[2] * Math.PI / 180, dx = Math.cos(a), dz = Math.sin(a), nx = -dz, nz = dx, rh = r[1], t = r[0];
      let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
      for (const q of p) { const u = q[0] * dx + q[1] * dz, v = q[0] * nx + q[1] * nz; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
      const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2, Lu = Math.max(.5, (u1 - u0) / 2), Lv = Math.max(.5, (v1 - v0) / 2);
      const pl = (k0, ku, kv) => [top + k0 - ku * cu - kv * cv, ku * dx + kv * nx, ku * dz + kv * nz];
      const P = t === 3 ? [pl(rh / 2, 0, -rh / (2 * Lv))] : [pl(rh, 0, -rh / Lv), pl(rh, 0, rh / Lv)];
      if (t === 2) P.push(pl(rh * Lu / Lv, -rh / Lv, 0), pl(rh * Lu / Lv, rh / Lv, 0));
      return { P, dx, dz, nx, nz };
    };
    const planeY = (P, x, z) => { let y = 1e9; for (const q of P) y = Math.min(y, q[0] + q[1] * x + q[2] * z); return y; };
    const clipHalf = (poly, g) => { // houd de punten met g(x,z) <= 0 (Sutherland-Hodgman)
      const out = [];
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i], e = poly[(i + 1) % poly.length], ga = g[0] + g[1] * a[0] + g[2] * a[1], ge = g[0] + g[1] * e[0] + g[2] * e[1];
        if (ga <= 0) out.push(a);
        if ((ga < 0 && ge > 0) || (ga > 0 && ge < 0)) { const t = ga / (ga - ge); out.push([a[0] + (e[0] - a[0]) * t, a[1] + (e[1] - a[1]) * t]); }
      }
      return out;
    };
    // knikpunten van het dak langs een muur (waar een ander dakvlak het overneemt)
    const roofBreaks = (P, a, e) => {
      const ts = [0, 1];
      for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
        const f = q => (P[i][0] - P[j][0]) + (P[i][1] - P[j][1]) * q[0] + (P[i][2] - P[j][2]) * q[1], fa = f(a), fe = f(e);
        if ((fa < 0) !== (fe < 0) && Math.abs(fa - fe) > 1e-6) ts.push(fa / (fa - fe));
      }
      return ts.sort((x, y) => x - y);
    };
    // toren: vierkante schacht (natuursteen) met spits (n zijden); ook voor belforten
    const stoneCol = new THREE.Color(0xd8d0c0), slate = new THREE.Color(0x39424a);
    const addTower = (ch, x, z, y0, yTop, ts, spH, ang, sides = 4, col = stoneCol, spCol = slate) => {
      const B = ch.stone, R = ch.roof, ca = Math.cos(ang), sa = Math.sin(ang), hs = ts / 2;
      const cn = [[-hs, -hs], [hs, -hs], [hs, hs], [-hs, hs]].map(([a, b]) => [x + a * ca - b * sa, z + a * sa + b * ca]);
      for (let i = 0; i < 4; i++) {
        const a = cn[i], e = cn[(i + 1) % 4], n = B.n, uL = Math.max(1, Math.round(ts / 3.2));
        B.v.push(a[0], y0, a[1], e[0], y0, e[1], e[0], yTop, e[1], a[0], yTop, a[1]); B.uv.push(0, 0, uL, 0, uL, (yTop - y0) / 3.1, 0, (yTop - y0) / 3.1);
        B.c.push(col.r * .8, col.g * .8, col.b * .8, col.r * .8, col.g * .8, col.b * .8, col.r, col.g, col.b, col.r, col.g, col.b); B.idx.push(n, n + 1, n + 2, n, n + 2, n + 3); B.n += 4;
      }
      // kroonlijst + spits
      const s0 = R.n, rr = hs * 1.08; R.v.push(x, yTop + spH, z); R.uv.push(0, spH / 2); R.c.push(spCol.r, spCol.g, spCol.b); R.n++;
      for (let i = 0; i <= sides; i++) { const t = ang + Math.PI / sides + i / sides * Math.PI * 2, q = sides === 4 ? rr * Math.SQRT2 : rr; R.v.push(x + Math.cos(t) * q, yTop - .2, z + Math.sin(t) * q); R.uv.push(i * ts / sides / 2, 0); R.c.push(spCol.r, spCol.g, spCol.b); R.n++; }
      for (let i = 0; i < sides; i++) R.idx.push(s0, s0 + 1 + i, s0 + 2 + i);
    };
    const walls = r.walls = []; // straatgevels voor echte foto's (mapillary.js)
    for (const b of d.buildings) {
      const p = b.p; if (p.length < 3) continue;
      let area = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) area += (p[j][0] + p[i][0]) * (p[j][1] - p[i][1]); area = area / 2;
      const ccw = area > 0, A = Math.abs(area);
      const big = /church|cathedral|chapel/.test(b.c);
      const church = /church|cathedral/.test(b.c) && A > 180 && !b.g;
      let h = b.h || (big ? 20 : (b.c === 'garage' || b.c === 'shed' || A < 25) ? 3 : 5.5 + rnd() * 5 + (A > 400 ? 3 : 0));
      if (church) h = Math.max(h, Math.min(16, 9 + A / 250));
      const base = b.y - 1.5, top = b.y + h;
      const ch = chunk(p[0][0], p[0][1]), roof = ch.roof;
      const real = b.r && !church ? roofPlanes(p, b.r, top) : null;
      // gevelstijl: baksteen (wit of antraciet schrijnwerk), herenhuis met lijstwerk in het centrum, sobere pleistergevel
      const useBrick = big || alp ? false : rnd() < .62, centre = Math.hypot(p[0][0], p[0][1]) < 450;
      const W = big ? ch.stone : useBrick ? (rnd() < .55 ? ch.brick : ch.brick2) : (centre && rnd() < .75 ? ch.plaster : ch.plaster2);
      const wc = (useBrick ? brickCols : plasterCols)[Math.floor(rnd() * 6) % (useBrick ? 6 : 5)];
      // benedenverdieping: winkelpui in het centrum, anders deur + raam
      let cx = 0, cz = 0; for (const q of p) { cx += q[0]; cz += q[1]; } cx /= p.length; cz /= p.length;
      const gfH = h > 4.5 && !big && A > 30 ? 3.2 : 0, shop = gfH && Math.hypot(cx, cz) < 420 && A > 45 && rnd() < .8;
      const GF = shop ? ch.shop : ch.house, gfRep = shop ? 12.8 : 6.4;
      const quad = (B, a, e, y0, y1, u1, v0, v1, col) => {
        const n = B.n; B.v.push(a[0], y0, a[1], e[0], y0, e[1], e[0], y1, e[1], a[0], y1, a[1]); B.uv.push(0, v0, u1, v0, u1, v1, 0, v1);
        // zachte schaduw onderaan de muur (omgevingsocclusie)
        const ao = y0 < b.y ? .78 : 1; B.c.push(col.r * ao, col.g * ao, col.b * ao, col.r * ao, col.g * ao, col.b * ao, col.r, col.g, col.b, col.r, col.g, col.b);
        if (ccw) B.idx.push(n, n + 2, n + 1, n, n + 3, n + 2); else B.idx.push(n, n + 1, n + 2, n, n + 2, n + 3); B.n += 4;
      };
      for (let i = 0; i < p.length; i++) {
        const a = p[i], e = p[(i + 1) % p.length], L = Math.hypot(e[0] - a[0], e[1] - a[1]); if (L < .05) continue;
        const sh = .9 + rnd() * .1; tmp.copy(wc).multiplyScalar(sh);
        if (L > 2.5) { // gevel aan de straat? buitenwaartse normaal bepalen
          const mx = (a[0] + e[0]) / 2, mz = (a[1] + e[1]) / 2, [q] = r.nearest(mx, mz, 36);
          if (q < 36) { let nx = (e[1] - a[1]) / L, nz = -(e[0] - a[0]) / L; if (pip(mx + nx * .3, mz + nz * .3, p)) { nx = -nx; nz = -nz; } walls.push({ a, e, L, y0: base, y1: top, g: b.y, nx, nz }); }
        }
        const uL = Math.max(1, Math.round(L / 3.2));
        if (gfH && L > 2.5) {
          const gc = shop ? tmp2.setScalar(.92 + rnd() * .08) : tmp;
          quad(GF, a, e, base, b.y + gfH, Math.max(1, Math.round(L / gfRep * (shop ? 4 : 2))) / (shop ? 4 : 2), (base - b.y) / gfH, 1, gc);
          quad(W, a, e, b.y + gfH, top, uL, 0, (top - b.y - gfH) / 3.1, tmp);
        } else quad(W, a, e, base, top, uL, (base - b.y) / 3.1, (top - b.y) / 3.1, tmp);
        if (real) { // puntgevel / zijmuur tot tegen het echte dak
          const ts = roofBreaks(real.P, a, e), y0 = top, v0 = (top - b.y - gfH) / 3.1;
          for (let k = 0; k + 1 < ts.length; k++) {
            const t0 = ts[k], t1 = ts[k + 1]; if (t1 - t0 < 1e-4) continue;
            const pa = [a[0] + (e[0] - a[0]) * t0, a[1] + (e[1] - a[1]) * t0], pe = [a[0] + (e[0] - a[0]) * t1, a[1] + (e[1] - a[1]) * t1];
            const ya = planeY(real.P, pa[0], pa[1]), ye = planeY(real.P, pe[0], pe[1]); if (ya < y0 + .03 && ye < y0 + .03) continue;
            const n = W.n; W.v.push(pa[0], y0, pa[1], pe[0], y0, pe[1], pe[0], Math.max(y0, ye), pe[1], pa[0], Math.max(y0, ya), pa[1]);
            W.uv.push(uL * t0, v0, uL * t1, v0, uL * t1, v0 + (Math.max(y0, ye) - y0) / 3.1, uL * t0, v0 + (Math.max(y0, ya) - y0) / 3.1);
            for (let q = 0; q < 4; q++) W.c.push(tmp.r, tmp.g, tmp.b);
            if (ccw) W.idx.push(n, n + 2, n + 1, n, n + 3, n + 2); else W.idx.push(n, n + 1, n + 2, n, n + 2, n + 3); W.n += 4;
          }
        }
      }
      // dak
      let rc = big ? new THREE.Color(0x3d4a52) : roofCols[Math.floor(rnd() * 4)];
      if (b.rc) { // kleur uit de luchtfoto, iets opgehelderd (schaduw en nevel in de foto)
        rc = new THREE.Color('#' + b.rc); const hsl = {}; rc.getHSL(hsl); rc.setHSL(hsl.h, Math.min(1, hsl.s * 1.1), Math.min(.58, Math.max(.2, hsl.l * 1.25 + .04)));
      }
      let minR = 1e9; for (const q of p) minR = Math.min(minR, Math.hypot(q[0] - cx, q[1] - cz));
      const pitched = church || (!b.h && A < 450 && h > 4 && p.length <= 12);
      const obb = pitched && gableBox(p, A, church ? .5 : .82);
      if (real) {
        for (let k = 0; k < real.P.length; k++) {
          let reg = p.map(q => [q[0], q[1]]);
          for (let j = 0; j < real.P.length && reg.length > 2; j++) if (j !== k) reg = clipHalf(reg, [real.P[k][0] - real.P[j][0], real.P[k][1] - real.P[j][1], real.P[k][2] - real.P[j][2]]);
          if (reg.length < 3) continue;
          let tri; try { tri = THREE.ShapeUtils.triangulateShape(reg.map(q => new THREE.Vector2(q[0], q[1])), []); } catch (e) { tri = []; }
          const s0 = roof.n, Pk = real.P[k], sl = Math.hypot(1, Math.hypot(Pk[1], Pk[2]));
          for (const q of reg) {
            roof.v.push(q[0], Pk[0] + Pk[1] * q[0] + Pk[2] * q[1] + .02, q[1]);
            roof.uv.push((q[0] * real.dx + q[1] * real.dz) / 2, (q[0] * real.nx + q[1] * real.nz) * sl / 2); roof.c.push(rc.r, rc.g, rc.b); roof.n++;
          }
          for (const t of tri) { // één windingsrichting met de normaal omhoog (beide samen heffen de normalen op: zwarte daken)
            const A_ = reg[t[0]], B_ = reg[t[1]], C_ = reg[t[2]], up = (B_[1] - A_[1]) * (C_[0] - A_[0]) - (B_[0] - A_[0]) * (C_[1] - A_[1]) > 0;
            if (up) roof.idx.push(s0 + t[0], s0 + t[1], s0 + t[2]); else roof.idx.push(s0 + t[0], s0 + t[2], s0 + t[1]);
          }
        }
      } else if (obb) {
        // zadeldak: nok evenwijdig aan de straatkant bij smalle rijhuizen, anders in de lengte
        const [o, u, v, lu, lv] = obb, row = lv < 8.5 && lu / lv > 1.5;
        const [ra, rb, la, lb] = row ? [v, u, lv, lu] : [u, v, lu, lv]; // nok langs ra
        const ov = .35, rh = Math.min(church ? 11 : 5.5, Math.max(1.8, lb / 2 * (row ? .75 : .9)));
        const P = (s1, s2, y) => [o[0] + ra[0] * (s1 - la / 2) + rb[0] * s2, y, o[1] + ra[1] * (s1 - la / 2) + rb[1] * s2];
        const c1 = P(-ov, -lb / 2 - ov, top - .25), c2 = P(la + ov, -lb / 2 - ov, top - .25), c3 = P(la + ov, lb / 2 + ov, top - .25), c4 = P(-ov, lb / 2 + ov, top - .25);
        const r1 = P(-ov, 0, top + rh), r2 = P(la + ov, 0, top + rh);
        const sl = Math.hypot(lb / 2, rh) / 2;
        for (const [q1, q2, q3, q4] of [[c1, c2, r2, r1], [c3, c4, r1, r2]]) {
          const n = roof.n; for (const q of [q1, q2, q3, q4]) { roof.v.push(...q); roof.c.push(rc.r, rc.g, rc.b); } roof.uv.push(0, 0, la / 2, 0, la / 2, sl, 0, sl); roof.n += 4;
          roof.idx.push(n, n + 1, n + 2, n, n + 2, n + 3, n, n + 2, n + 1, n, n + 3, n + 2);
        }
        // puntgevels
        for (const [q1, q2, q3] of [[P(0, -lb / 2, top), P(0, lb / 2, top), P(0, 0, top + rh - .2)], [P(la, -lb / 2, top), P(la, lb / 2, top), P(la, 0, top + rh - .2)]]) {
          const n = W.n; W.v.push(...q1, ...q2, ...q3); W.uv.push(0, 0, lb / 3.2, 0, lb / 6.4, .5); for (let k = 0; k < 3; k++) W.c.push(tmp.r, tmp.g, tmp.b); W.idx.push(n, n + 1, n + 2, n, n + 2, n + 1); W.n += 3;
        }
        // kerktoren met naaldspits aan de westkant
        if (church) {
          const ts = Math.min(9, Math.max(5, lb * .42)), west = P(0, 0, 0)[0] < P(la, 0, 0)[0], s1 = west ? ts / 2 : la - ts / 2, c = P(s1, 0, 0);
          addTower(ch, c[0], c[2], base, b.y + h + rh + 6 + Math.min(18, A / 120), ts, ts * 2.4, Math.atan2(ra[1], ra[0]), 8);
        }
      } else if (pitched) {
        const rh = Math.min(5, Math.max(1.5, minR * .8));
        const c0 = roof.n; roof.v.push(cx, top + rh, cz); roof.uv.push(cx / 2, cz / 2); roof.c.push(rc.r, rc.g, rc.b); roof.n++;
        for (const q of p) { roof.v.push(q[0], top, q[1]); roof.uv.push(q[0] / 2, q[1] / 2 + 1); roof.c.push(rc.r, rc.g, rc.b); roof.n++; }
        for (let i = 0; i < p.length; i++) { const a = c0 + 1 + i, e = c0 + 1 + (i + 1) % p.length; if (ccw) roof.idx.push(c0, e, a); else roof.idx.push(c0, a, e); }
      } else {
        let tri; try { tri = THREE.ShapeUtils.triangulateShape(p.map(q => new THREE.Vector2(q[0], q[1])), []); } catch (e) { tri = []; }
        const s0 = roof.n; const fc = b.rc ? rc : tmp.setHex(0x6d6a66);
        for (const q of p) { roof.v.push(q[0], top, q[1]); roof.uv.push(q[0] / 2, q[1] / 2); roof.c.push(fc.r, fc.g, fc.b); roof.n++; }
        for (const t of tri) { const A_ = p[t[0]], B_ = p[t[1]], C_ = p[t[2]]; if ((B_[1] - A_[1]) * (C_[0] - A_[0]) - (B_[0] - A_[0]) * (C_[1] - A_[1]) > 0) roof.idx.push(s0 + t[0], s0 + t[1], s0 + t[2]); else roof.idx.push(s0 + t[0], s0 + t[2], s0 + t[1]); }
      }
      // Sint-Truiden: belfort op het stadhuis (Grote Markt) en de abdijtoren
      if (!d.o && !d.towers && b.c === 'public' && Math.hypot(cx + 39, cz - 122) < 25) addTower(ch, cx, cz, base, b.y + 30, 8, 12, Math.atan2(p[1][1] - p[0][1], p[1][0] - p[0][0]), 8, new THREE.Color(0xc9b8a0));
      if (!d.o && !d.towers && b.c === 'monastery' && A > 5000) {
        let nq = p[0]; for (const q of p) if (Math.hypot(q[0], q[1]) < Math.hypot(nq[0], nq[1])) nq = q;
        const dl = Math.hypot(cx - nq[0], cz - nq[1]) || 1; addTower(ch, nq[0] + (cx - nq[0]) / dl * 9, nq[1] + (cz - nq[1]) / dl * 9, base, b.y + 40, 10, 7, Math.atan2(p[1][1] - p[0][1], p[1][0] - p[0][0]));
      }
    }
    // torens met hun echte hoogte (tools/grb.py): [x, z, grond, hoogte, breedte, spits, hoek, zijden, kleur]
    for (const t of d.towers || []) addTower(chunk(t[0], t[1]), t[0], t[1], t[2] - 1.5, t[2] + t[3], t[4], t[5], t[6], t[7], t[8] ? new THREE.Color('#' + t[8]) : undefined);
    const mk = (o, map) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(o.v, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(o.c, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(o.uv, 2)); g.setIndex(o.idx); g.computeVertexNormals();
      const m = new THREE.Mesh(g, map); m.castShadow = true; m.receiveShadow = true; return m;
    };
    w.userData.chunks = [];
    for (const c of chunks.values()) {
      const g = new THREE.Group(); g.userData.c = [c.cx, c.cz];
      for (const k of ['brick', 'brick2', 'plaster', 'plaster2', 'stone', 'shop', 'house']) if (c[k].n) g.add(mk(c[k], facadeMats[k]));
      if (c.roof.n) g.add(mk(c.roof, roofMat));
      w.add(g); w.userData.chunks.push(g);
    }
  }
  // Straatbomen en lantaarnpalen langs het parcours, plus bomen in open groen
  const trees = treeSet(9000), bloom = treeSet(6000, true), lp = lamps(1200);
  for (let s = 0, k = 0; !free && s < r.len; s += 16, k++) {
    const i = Math.floor(s / r.len * r.N), p = r.pts[i], q = r.pts[(i + 2) % r.N], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    const nx = -(q[1] - p[1]) / l, nz = (q[0] - p[0]) / l;
    for (const side of [1, -1]) {
      const off = 3.6 + 1.6, x = p[0] + nx * off * side, z = p[1] + nz * off * side;
      if (isBuilt(x + nx * side * 2, z + nz * side * 2) || isBuilt(x, z)) continue;
      if (berg && (r.h[i] > 1420 || rnd() < .5) || alp || i > drawTo) continue;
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
      (l.c === 'orchard' ? bloom : trees).add(x, th(x, z), z, sc * (.85 + rnd() * .3)); k++;
    }
  }
  const conifers = alp ? coniferSet(Math.max(1, (d.trees || []).length / 3)) : null;
  if (alp) w.add(alpGrass(r, th, drawTo, isBuilt, cfg.quality === 'laag' ? 6000 : cfg.quality === 'hoog' ? 30000 : 16000));
  if (alp && d.trees) { // echte boomtoppen uit LiDAR (DSM - DTM): [x*2, z*2, hoogte]
    // de lijst staat dichtst-bij-de-weg eerst; minder bomen op lagere kwaliteit
    const T = d.trees, lim = Math.min(T.length, 3 * (cfg.quality === 'laag' ? 7000 : cfg.quality === 'hoog' ? 30000 : 16000)); for (let k = 0; k < lim; k += 3) { const x = T[k] / 2, z = T[k + 1] / 2; if (isBuilt(x, z) || r.nearest(x, z, 8)[0] < 6.5) continue; conifers.add(x, th(x, z), z, Math.min(40, Math.max(4, T[k + 2]))); }
  }
  // haarspeldbochten: nummerpaaltje aan de buitenkant
  for (const [i, n, dx, dz] of (d.hairpins || [])) {
    const p = r.pts[i], s = hairpinSign(n), x = p[0] + dx * 5.6, z = p[1] + dz * 5.6; s.position.set(x, Math.min(r.h[i], th(x, z)) + .05, z); s.rotation.y = Math.atan2(-dx, -dz); w.add(s);
  }
  for (let t = 0; t < (alp ? 0 : berg ? 120000 : 30000) && trees.meshes[0].count < (berg ? 8500 : 2600); t++) {
    // bergen: dichter bos dicht bij de weg, niets op de kale top
    const near = berg && rnd() < .7, i = Math.floor(rnd() * r.N), pp = r.pts[i];
    const x = near ? pp[0] + (rnd() - .5) * 260 : G.x0 + rnd() * G.nx * G.s, z = near ? pp[1] + (rnd() - .5) * 260 : G.z0 + rnd() * G.nz * G.s;
    if (isBuilt(x, z) || urban.has(Math.floor(x / 20) + ',' + Math.floor(z / 20)) && rnd() < .85) continue;
    const [q] = r.nearest(x, z, 30); if (q < 8) continue;
    const y = th(x, z); if (berg && (y > 1560 || y > 1420 && rnd() < (y - 1420) / 140)) continue;
    trees.add(x, y, z, berg ? .55 + rnd() * .5 : .7 + rnd() * .7);
  }
  if (berg) w.add(summitTower(d, r));
  w.add(...trees.meshes, ...bloom.meshes, ...lp.meshes); if (conifers) w.add(...conifers.meshes);
  if (!free) addStreetLife(w, r, um, isBuilt);
  scene.fog.near = alp ? 350 : berg ? 500 : 160; scene.fog.far = alp ? 17000 : berg ? 7000 : 1200;
}

/* ---------- renner ---------- */
// Glans voor fiets en helm: een kleine omgevingskaart (eenmalig)
const pmrem = new THREE.PMREMGenerator(renderer);
export const envTex = pmrem.fromScene(new RoomEnvironment(), .04).texture;
const kitCache = {};
function kitTex(c1, c2) {
  const k = c1 + '_' + c2; if (kitCache[k]) return kitCache[k];
  const A = '#' + new THREE.Color(c1).getHexString(), B = '#' + new THREE.Color(c2).getHexString();
  return kitCache[k] = canvasTex(256, 256, (x, w, h) => {
    x.fillStyle = A; x.fillRect(0, 0, w, h);
    // schouderstuk, biesjes en boord in de tweede kleur
    const yoke = x.createLinearGradient(0, h * .3, 0, h * .4); yoke.addColorStop(0, B); yoke.addColorStop(1, A);
    x.fillStyle = B; x.fillRect(0, 0, w, h * .32); x.fillStyle = yoke; x.fillRect(0, h * .3, w, h * .1);
    x.fillStyle = 'rgba(255,255,255,.85)'; x.fillRect(0, h * .3, w, h * .012);
    x.fillStyle = B; x.fillRect(0, h * .9, w, h * .1); x.fillStyle = 'rgba(255,255,255,.85)'; x.fillRect(0, h * .885, w, h * .012);
    x.fillStyle = 'rgba(0,0,0,.08)'; x.fillRect(0, h * .55, w, h * .02);
    // stof
    for (let i = 0; i < 1800; i++) { x.fillStyle = i % 2 ? 'rgba(0,0,0,.05)' : 'rgba(255,255,255,.05)'; x.fillRect(Math.random() * w, Math.random() * h, 1.5, 1.5); }
  }, false);
}
const shinTex = canvasTex(64, 128, (x, w, h) => { x.fillStyle = '#d9a27c'; x.fillRect(0, 0, w, h); x.fillStyle = '#f4f4f4'; x.fillRect(0, 0, w, h * .34); x.fillStyle = '#ddd'; x.fillRect(0, h * .3, w, h * .04); }, false);
const helmTex = {};
function helmetTex(c) {
  if (helmTex[c]) return helmTex[c]; const A = '#' + new THREE.Color(c).getHexString();
  return helmTex[c] = canvasTex(128, 64, (x, w, h) => {
    x.fillStyle = '#f5f6f7'; x.fillRect(0, 0, w, h); x.fillStyle = A; x.fillRect(0, h * .1, w, h * .16);
    x.fillStyle = '#1a1d22'; for (let i = 0; i < 7; i++) x.fillRect(w * (.08 + i * .13), h * .35, w * .06, h * .3);
  }, false);
}
const Sm = (c, r = .5, m = 0, extra = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m, envMap: envTex, envMapIntensity: .8, ...extra });
function tube(a, b, r, seg = 8) {
  const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b), g = new THREE.CylinderGeometry(r, r, va.distanceTo(vb), seg);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize());
  return g.applyMatrix4(new THREE.Matrix4().compose(va.add(vb).multiplyScalar(.5), q, new THREE.Vector3(1, 1, 1)));
}
const at3 = (g, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz)));
function capsuleAB(a, b, r, sx, sz) {
  const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b), L = va.distanceTo(vb), g = new THREE.CapsuleGeometry(r, Math.max(.01, L - 2 * r * .6), 6, 14);
  g.scale(sx, 1, sz);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize());
  return g.applyMatrix4(new THREE.Matrix4().compose(va.add(vb).multiplyScalar(.5), q, new THREE.Vector3(1, 1, 1)));
}
const merge = gs => mergeGeometries(gs.map(g => g.index ? g.toNonIndexed() : g).map(g => { for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); return g; }));
// gedeelde geometrie voor alle renners
let RG = null;
function riderGeo() {
  if (RG) return RG;
  // wiel: diepe velg + band + 16 spaken
  const tire = new THREE.TorusGeometry(.335, .026, 8, 40).rotateY(Math.PI / 2);
  const rimG = merge([at3(new THREE.TorusGeometry(.29, .035, 6, 40), 0, 0, 0, 0, Math.PI / 2, 0, 1, 1, .45),
    ...Array.from({ length: 16 }, (_, i) => at3(new THREE.CylinderGeometry(.0035, .0035, .56, 3), 0, 0, 0, i * Math.PI / 16)),
    at3(new THREE.CylinderGeometry(.035, .035, .1, 10), 0, 0, 0, 0, 0, Math.PI / 2)]);
  const BB = [0, .37, -.03], ST = [0, .88, -.2], HT = [0, .86, .41], HB = [0, .62, .48];
  const frame = merge([tube([0, .35, -.48], BB, .017), tube(BB, ST, .026), tube(ST, HT, .022), tube(BB, [0, .82, .40], .032), tube([0, .9, .42], HB, .026),
    tube([0, .35, -.48], ST, .014), tube([.05, .35, .52], [.02, .62, .47], .016), tube([-.05, .35, .52], [-.02, .62, .47], .016)]);
  const dark = merge([tube(ST, [0, .97, -.23], .014), tube(HT, [0, .95, .47], .02), tube([0, .95, .47], [0, .95, .56], .018),
    at3(new THREE.BoxGeometry(.13, .035, .27), 0, .99, -.24, .05), // zadel
    tube([-.2, .95, .56], [.2, .95, .56], .013), // stuur
    ...[1, -1].flatMap(sd => [tube([sd * .2, .95, .56], [sd * .2, .93, .64], .014), tube([sd * .2, .93, .64], [sd * .2, .83, .62], .014), tube([sd * .2, .83, .62], [sd * .2, .8, .55], .014)]),
    at3(new THREE.CylinderGeometry(.11, .11, .012, 28), .06, .37, -.03, 0, 0, Math.PI / 2), // kettingblad
    at3(new THREE.CylinderGeometry(.055, .055, .02, 16), .06, .35, -.48, 0, 0, Math.PI / 2), // cassette
    tube([.06, .4, -.03], [.06, .38, -.48], .005), tube([.06, .27, -.03], [.06, .31, -.48], .005), // ketting
    at3(new THREE.CylinderGeometry(.035, .035, .18, 10), 0, .6, .25, -.9), // bidon
  ]);
  const crank = merge([at3(new THREE.BoxGeometry(.02, .17, .03), .08, .085, 0), at3(new THREE.BoxGeometry(.09, .02, .05), .12, .17, 0),
    at3(new THREE.BoxGeometry(.02, .17, .03), -.08, -.085, 0), at3(new THREE.BoxGeometry(.09, .02, .05), -.12, -.17, 0)]);
  // lichaam
  const torso = capsuleAB([0, 1.02, -.18], [0, 1.34, .3], .155, 1.15, .85);
  const sleeves = merge([1, -1].map(sd => capsuleAB([sd * .17, 1.33, .3], [sd * .19, 1.16, .43], .052, 1, 1)));
  const fore = merge([1, -1].map(sd => capsuleAB([sd * .19, 1.16, .43], [sd * .2, .97, .6], .036, 1, 1)));
  const gloves = merge([1, -1].map(sd => at3(new THREE.SphereGeometry(.045, 10, 8), sd * .2, .955, .615)));
  const hips = at3(new THREE.SphereGeometry(.15, 14, 10), 0, 1.0, -.18, 0, 0, 0, 1.15, .75, 1.05);
  const head = at3(new THREE.SphereGeometry(.1, 16, 12), 0, 1.45, .45, 0, 0, 0, .95, 1, 1.05);
  const neck = tube([0, 1.33, .3], [0, 1.43, .42], .052);
  const helm = at3(new THREE.SphereGeometry(.13, 18, 10, 0, Math.PI * 2, 0, 1.75), 0, 1.5, .43, -.25, 0, 0, 1, .8, 1.3);
  const glasses = at3(new THREE.CylinderGeometry(.104, .104, .04, 16, 1, true, -1.15, 2.3), 0, 1.46, .455);
  const thigh = new THREE.CapsuleGeometry(.075, 1, 4, 10), shin = new THREE.CapsuleGeometry(.052, 1, 4, 10), foot = new THREE.BoxGeometry(.085, .07, .25);
  return RG = { tire, rimG, frame, dark, crank, torso, sleeves, fore, gloves, hips, head, neck, helm, glasses, thigh, shin, foot };
}
export function buildRider(jc = 0x0c8fd6, jc2 = 0xffffff, frameCol = 0xff6a13) {
  const G = riderGeo(), g = new THREE.Group();
  const kit = new THREE.MeshLambertMaterial({ map: kitTex(jc, jc2) }), kit2 = new THREE.MeshLambertMaterial({ color: jc2 });
  const black = new THREE.MeshLambertMaterial({ color: 0x15181c }), skin = new THREE.MeshLambertMaterial({ color: 0xd9a27c });
  const mesh = (geo, mat) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; return m; };
  const wheel = z => { const w = new THREE.Group(); w.position.set(0, .35, z); w.add(mesh(G.tire, RM.tire), mesh(G.rimG, RM.rim)); return w; };
  const wf = wheel(.52), wr = wheel(-.48); g.add(wf, wr);
  g.add(mesh(G.frame, Sm(frameCol, .32, .35)), mesh(G.dark, RM.dark));
  const crank = mesh(G.crank, RM.alu); crank.position.set(0, .37, -.03); g.add(crank);
  g.add(mesh(G.torso, kit), mesh(G.sleeves, kit2), mesh(G.fore, skin), mesh(G.gloves, black), mesh(G.hips, black), mesh(G.head, skin), mesh(G.neck, skin),
    mesh(G.helm, Sm(0xffffff, .35, 0, { map: helmetTex(jc) })), mesh(G.glasses, RM.lens));
  const legs = [];
  for (const sd of [1, -1]) { const thigh = mesh(G.thigh, black), shin = mesh(G.shin, RM.shin), foot = mesh(G.foot, RM.shoe); g.add(thigh, shin, foot); legs.push({ sd, thigh, shin, foot }); }
  // zachte schaduwvlek onder de fiets (voor Google 3D, waar geen echte schaduw valt)
  const blob = new THREE.Mesh(BLOB_G, BLOB_M); blob.position.y = .02; blob.renderOrder = 1; blob.visible = false; g.add(blob);
  g.userData = { wf, wr, legs, crank, lean: 0, pyaw: null, blob };
  return g;
}
const BLOB_G = new THREE.PlaneGeometry(1.1, 2.3).rotateX(-Math.PI / 2);
const BLOB_M = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, opacity: .55, map: canvasTex(64, 128, (x, w, h) => { const g = x.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2); g.addColorStop(0, 'rgba(0,0,0,.85)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.setTransform(1, 0, 0, 2, 0, 0); x.fillStyle = g; x.fillRect(0, 0, w, h / 2); }, false) });
const RM = {
  tire: new THREE.MeshLambertMaterial({ color: 0x131416 }), rim: Sm(0x1b1d21, .35, .3), dark: Sm(0x1c1f24, .5, .2), alu: Sm(0x9aa0a8, .3, .8),
  lens: Sm(0x101418, .08, .6, { envMapIntensity: 1.6 }), shin: new THREE.MeshLambertMaterial({ map: shinTex }), shoe: Sm(0xf4f4f4, .4, 0),
};
const Y = new THREE.Vector3(0, 1, 0), _h = new THREE.Vector3(), _f = new THREE.Vector3(), _k = new THREE.Vector3(), _d = new THREE.Vector3(), _p = new THREE.Vector3();
function place(m, a, b, len) { m.position.copy(a).add(b).multiplyScalar(.5); m.scale.set(1, a.distanceTo(b) / (len + .15), 1); m.quaternion.setFromUnitVectors(Y, _d.copy(b).sub(a).normalize()); }
export function animRider(rider, phase, wheelTurn) {
  const { wf, wr, legs, crank } = rider.userData;
  wf.rotation.x += wheelTurn; wr.rotation.x += wheelTurn;
  if (crank) crank.rotation.x = Math.PI / 2 - phase;
  for (const L of legs) {
    const a = phase + (L.sd > 0 ? 0 : Math.PI);
    _h.set(L.sd * .1, .99, -.17);
    _f.set(L.sd * .13, .37 + Math.sin(a) * .17, -.03 + Math.cos(a) * .17);
    const d = _h.distanceTo(_f), l1 = .47;
    const k = Math.sqrt(Math.max(0, l1 * l1 - (d / 2) ** 2));
    _d.copy(_f).sub(_h).normalize(); _p.set(0, _d.z, -_d.y).normalize();
    _k.copy(_h).add(_f).multiplyScalar(.5).addScaledVector(_p, k);
    place(L.thigh, _h, _k, 1); place(L.shin, _k, _f, 1);
    L.foot.position.set(_f.x, _f.y + .01, _f.z + .05); L.foot.rotation.x = Math.sin(a) * .25;
  }
}
// overhellen in bochten: tan(helling) = v·ω/g
export function leanRider(rider, yaw, v, dt) {
  const u = rider.userData; if (u.pyaw == null || dt <= 0) { u.pyaw = yaw; return 0; }
  let dy = yaw - u.pyaw; while (dy > Math.PI) dy -= 6.283; while (dy < -Math.PI) dy += 6.283; u.pyaw = yaw;
  const target = Math.max(-.42, Math.min(.42, -Math.atan(v * (dy / dt) / 9.81)));
  u.lean += (target - u.lean) * Math.min(1, dt * 3); return u.lean;
}

// Verre gebouwvakken verbergen (scheelt veel rekenwerk op een tablet)
export function cullChunks(p, far = 1100) {
  const ch = world.userData.chunks; if (!ch) return;
  for (const g of ch) g.visible = Math.hypot(g.userData.c[0] - p.x, g.userData.c[1] - p.z) < far;
}
