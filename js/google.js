// Google Photorealistic 3D Tiles: echte 3D-stad (eigen API-sleutel nodig)
import * as THREE from 'three';
import { TilesRenderer } from '3d-tiles-renderer';
import { GoogleCloudAuthPlugin, GLTFExtensionsPlugin, TileCompressionPlugin, UnloadTilesPlugin } from '3d-tiles-renderer/plugins';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { log } from './state.js';

// Moet gelijk zijn aan tools/prep.py
let LAT0 = 50.8166, LON0 = 5.1866, KX = 111320 * Math.cos(LAT0 * Math.PI / 180); const KZ = 110574;
const ST = [50.8166, 5.1866];
const D2R = Math.PI / 180;

export const google = { tiles: null, active: false };
// Aparte camera voor het tegelbeheer met een korte zichtafstand: anders vraagt de horizon zoveel
// tegels dat de cache (400 MB) volloopt en alles op het grofste niveau blijft hangen.
const TILE_FAR = 2600;
let tileCam = null;
const ray = new THREE.Raycaster(); ray.firstHitOnly = true;
const DOWN = new THREE.Vector3(0, -1, 0);

export function startGoogle(scene, cam, renderer, key, route, quality = 'hoog', origin = ST) {
  // Eén tegelset per sessie hergebruiken: elke nieuwe set kost een root-aanvraag (dagquotum)
  let tiles = google.tiles;
  if (tiles) {
    setFrame(tiles, origin); scene.add(tiles.group); google.active = true;
    return mapRoute(route);
  }
  tiles = new TilesRenderer();
  tiles.registerPlugin(new GoogleCloudAuthPlugin({ apiToken: key, autoRefreshToken: true }));
  const draco = new DRACOLoader().setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.187.0/examples/jsm/libs/draco/gltf/');
  tiles.registerPlugin(new GLTFExtensionsPlugin({ dracoLoader: draco }));
  tiles.registerPlugin(new TileCompressionPlugin());
  tiles.registerPlugin(new UnloadTilesPlugin());
  tiles.errorTarget = quality === 'hoog' ? 8 : quality === 'laag' ? 16 : 12; // lager = scherper, maar te laag laat de tegelcache vollopen (dan blijft het beeld leeg)
  tileCam = cam.clone(); tiles.setCamera(tileCam);
  tiles.setResolutionFromRenderer(tileCam, renderer);

  // Lokaal assenstelsel: x = oost, y = omhoog, z = zuid, oorsprong op de Grote Markt
  google.tiles = tiles; setFrame(tiles, origin);
  scene.add(tiles.group);

  tiles.addEventListener('load-error', e => { log('Google-tegel fout: ' + (e.error && e.error.message)); if (!google.gotRoot && google.onFail) google.onFail(e.error); });
  tiles.addEventListener('load-tile-set', () => { google.gotRoot = true; });
  // fotogrammetrie zonder tonemapping: kleuren zoals op de foto
  tiles.addEventListener('load-model', ({ scene: m }) => m.traverse(o => { if (o.material) { o.material.toneMapped = false; } }));
  google.active = true;

  return mapRoute(route);
}

// oorsprong van het lokale assenstelsel (per wereld): x = oost, y = omhoog, z = zuid
function setFrame(tiles, o) {
  LAT0 = o[0]; LON0 = o[1]; KX = 111320 * Math.cos(LAT0 * Math.PI / 180);
  const enu = new THREE.Matrix4();
  tiles.ellipsoid.getEastNorthUpFrame(LAT0 * D2R, LON0 * D2R, 0, enu);
  const toLocal = new THREE.Matrix4().makeRotationX(-Math.PI / 2).multiply(enu.clone().invert());
  tiles.group.matrixAutoUpdate = false; tiles.group.matrix.copy(toLocal); tiles.group.updateMatrixWorld(true);
  google.toLocal = toLocal;
}
// Parcourspunten exact omzetten naar het Google-assenstelsel
function mapRoute(route) {
  const v = new THREE.Vector3(), tiles = google.tiles, toLocal = google.toLocal;
  google.offset = null;
  return route.pts.map(([x, z]) => {
    const lon = x / KX + LON0, lat = -z / KZ + LAT0;
    tiles.ellipsoid.getCartographicToPosition(lat * D2R, lon * D2R, 0, v);
    v.applyMatrix4(toLocal);
    return [v.x, v.z];
  });
}

export function stopGoogle(scene) {
  if (!google.tiles) return;
  scene.remove(google.tiles.group);
  google.active = false;
}

export function updateGoogle(cam, renderer) {
  if (!google.active) return;
  cam.updateMatrixWorld();
  tileCam.copy(cam); tileCam.far = Math.min(cam.far, TILE_FAR); tileCam.updateProjectionMatrix(); tileCam.updateMatrixWorld();
  google.tiles.setResolutionFromRenderer(tileCam, renderer);
  google.tiles.update();
}

// Hoogte van de echte grond onder (x, z), of null als er nog geen tegel is
export function googleGround(x, z) {
  if (!google.active) return null;
  ray.set(new THREE.Vector3(x, 6000, z), DOWN);
  // alleen zichtbare tegels: de raycaster raakt ook verborgen (grovere) tegels
  for (const h of ray.intersectObject(google.tiles.group, true)) { let o = h.object, vis = true; while (o) { if (!o.visible) { vis = false; break; } o = o.parent; } if (vis) return h.point.y; }
  return null;
}

// aantal tegels dat nu echt getoond wordt (0 = leeg beeld)
export const googleVisible = () => (google.tiles && google.tiles.visibleTiles ? google.tiles.visibleTiles.size : 0);
export function googleCredits() {
  if (!google.tiles) return '';
  const a = google.tiles.getAttributions().filter(x => x.type === 'string').map(x => x.value);
  return 'Google' + (a.length ? ' · ' + a.join(' · ') : '');
}
