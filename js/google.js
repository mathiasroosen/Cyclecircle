// Google Photorealistic 3D Tiles: echte 3D-stad (eigen API-sleutel nodig)
import * as THREE from 'three';
import { TilesRenderer } from '3d-tiles-renderer';
import { GoogleCloudAuthPlugin, GLTFExtensionsPlugin, TileCompressionPlugin, UnloadTilesPlugin } from '3d-tiles-renderer/plugins';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { log } from './state.js';

// Moet gelijk zijn aan tools/prep.py
const LAT0 = 50.8166, LON0 = 5.1866, KX = 111320 * Math.cos(LAT0 * Math.PI / 180), KZ = 110574;
const D2R = Math.PI / 180;

export const google = { tiles: null, active: false };
const ray = new THREE.Raycaster(); ray.firstHitOnly = true;
const DOWN = new THREE.Vector3(0, -1, 0);

export function startGoogle(scene, cam, renderer, key, route, quality = 'hoog') {
  // Eén tegelset per sessie hergebruiken: elke nieuwe set kost een root-aanvraag (dagquotum)
  let tiles = google.tiles;
  if (tiles) {
    scene.add(tiles.group); google.active = true; tiles.setCamera(cam);
    return mapRoute(route);
  }
  tiles = new TilesRenderer();
  tiles.registerPlugin(new GoogleCloudAuthPlugin({ apiToken: key, autoRefreshToken: true }));
  const draco = new DRACOLoader().setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.187.0/examples/jsm/libs/draco/gltf/');
  tiles.registerPlugin(new GLTFExtensionsPlugin({ dracoLoader: draco }));
  tiles.registerPlugin(new TileCompressionPlugin());
  tiles.registerPlugin(new UnloadTilesPlugin());
  tiles.errorTarget = quality === 'hoog' ? 5 : quality === 'laag' ? 12 : 8; // lager = scherper dichtbij
  tiles.setCamera(cam);
  tiles.setResolutionFromRenderer(cam, renderer);

  // Lokaal assenstelsel: x = oost, y = omhoog, z = zuid, oorsprong op de Grote Markt
  const enu = new THREE.Matrix4();
  tiles.ellipsoid.getEastNorthUpFrame(LAT0 * D2R, LON0 * D2R, 0, enu);
  const rot = new THREE.Matrix4().makeRotationX(-Math.PI / 2);
  const toLocal = rot.multiply(enu.clone().invert());
  tiles.group.matrixAutoUpdate = false;
  tiles.group.matrix.copy(toLocal);
  tiles.group.updateMatrixWorld(true);
  scene.add(tiles.group);

  tiles.addEventListener('load-error', e => { log('Google-tegel fout: ' + (e.error && e.error.message)); if (!google.gotRoot && google.onFail) google.onFail(e.error); });
  tiles.addEventListener('load-tile-set', () => { google.gotRoot = true; });
  // fotogrammetrie zonder tonemapping: kleuren zoals op de foto
  tiles.addEventListener('load-model', ({ scene: m }) => m.traverse(o => { if (o.material) { o.material.toneMapped = false; } }));
  google.tiles = tiles; google.active = true; google.toLocal = toLocal;

  return mapRoute(route);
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
  google.tiles.setResolutionFromRenderer(cam, renderer);
  google.tiles.update();
}

// Hoogte van de echte grond onder (x, z), of null als er nog geen tegel is
export function googleGround(x, z) {
  if (!google.active) return null;
  ray.set(new THREE.Vector3(x, 2000, z), DOWN);
  const hit = ray.intersectObject(google.tiles.group, true)[0];
  return hit ? hit.point.y : null;
}

export function googleCredits() {
  if (!google.tiles) return '';
  const a = google.tiles.getAttributions().filter(x => x.type === 'string').map(x => x.value);
  return 'Google' + (a.length ? ' · ' + a.join(' · ') : '');
}
