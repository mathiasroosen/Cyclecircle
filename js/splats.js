// Gaussian splats (test): een echte 3D-fotoscan van een stuk weg, getraind uit open Mapillary-foto's
// en getekend met Spark (World Labs, MIT). Alleen geladen in werelden met een scan, zodat de rest niets merkt.
import * as THREE from 'three';
import { cfg } from './state.js';

let S = null;

// list: [{ url }]; url + '.json' geeft { translate: middelpunt in de wereld, splats: aantal }
export async function startSplats(scene, renderer, list, { onFail, onLoad, onTop = [] } = {}) {
  stopSplats();
  if (!list || !list.length) return null;
  const me = S = { group: new THREE.Group(), meshes: [], alive: true, loaded: 0, splats: 0, list };
  let mod;
  try { mod = await import('@sparkjsdev/spark'); }
  catch (e) { onFail && onFail('Spark laadt niet: ' + e.message); return null; }
  if (!me.alive) return null;
  // hoeveel splats per beeld: tablets krijgen minder (LoD kiest zelf de belangrijkste)
  const q = cfg.quality === 'laag' ? .5 : cfg.quality === 'hoog' ? 1.5 : 1;
  // De scan wordt over de eigen 3D-wereld getekend (zonder dieptetest): waar de scan beeld heeft, zie je de echte
  // foto's, waar hij ophoudt de eigen wereld. Renners komen daarna nog bovenop.
  me.spark = new mod.SparkRenderer({ renderer, lodSplatScale: q, depthTest: false, depthWrite: false, transparent: true, clipXY: 3, maxPixelRadius: 1500 }); // grote splats vlak naast de weg niet wegknippen
  me.spark.renderOrder = 5;
  scene.add(me.spark, me.group);
  me.raised = [];
  for (const o of onTop) o.traverse(x => {
    if (!x.material || x.isSprite) return;
    const mats = Array.isArray(x.material) ? x.material : [x.material];
    me.raised.push([x, x.renderOrder, mats.map(m => m.transparent)]);
    x.renderOrder = 10; mats.forEach(m => { m.transparent = true; m.needsUpdate = true; });
  });
  for (const s of list) {
    const m = new mod.SplatMesh({
      url: s.url, lod: !!s.lod, // kleine scans in volle detail; LoD alleen voor grote scans (lod: true in splatdata)
      onLoad: mesh => {
        if (!me.alive) return;
        me.loaded++; me.splats += s.n || 0;
        onLoad && onLoad(me);
      },
    });
    // middelpunt staat in het bijbestand (.spz.json) dat tools/splat2spz.py schrijft
    fetch(s.url + '.json').then(r => r.json()).then(j => {
      // fix: gelijkvormigheid (s, R, t) die de scan op de weg van de app legt (camerabaan -> rijstrook, tools/splat_prep.py fit)
      const c = new THREE.Vector3().fromArray(j.translate);
      if (j.fix) {
        const R = j.fix.R, M = new THREE.Matrix4().set(R[0][0], R[0][1], R[0][2], 0, R[1][0], R[1][1], R[1][2], 0, R[2][0], R[2][1], R[2][2], 0, 0, 0, 0, 1);
        m.quaternion.setFromRotationMatrix(M); m.scale.setScalar(j.fix.s);
        c.applyMatrix4(M).multiplyScalar(j.fix.s).add(new THREE.Vector3().fromArray(j.fix.t));
      }
      m.position.copy(c); s.n = j.splats;
    }).catch(() => onFail && onFail('Fotoscan: middelpunt ontbreekt'));
    me.group.add(m); me.meshes.push(m);
  }
  return me;
}

export function stopSplats() {
  if (!S) return;
  S.alive = false;
  for (const [x, ro, tr] of S.raised || []) { x.renderOrder = ro; (Array.isArray(x.material) ? x.material : [x.material]).forEach((m, i) => { m.transparent = tr[i]; m.needsUpdate = true; }); }
  for (const m of S.meshes) { S.group.remove(m); m.dispose && m.dispose(); }
  S.group.parent && S.group.parent.remove(S.group);
  if (S.spark) { S.spark.parent && S.spark.parent.remove(S.spark); S.spark.dispose && S.spark.dispose(); }
  S = null;
}

export const splatState = () => S;

// Beelden per seconde meten in een wereld met fotoscan, en één keer melden (voor de test op de tablet)
export function splatTick(now, report) {
  if (!S || !S.loaded) return;
  if (!S.t0) { S.t0 = now; S.frames = 0; return; }
  S.frames++;
  if (!S.told && now - S.t0 > 12000) { S.told = true; report(S.frames / ((now - S.t0) / 1000)); }
}
