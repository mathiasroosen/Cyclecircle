// Ritten opslaan (IndexedDB), overzicht en FIT-export voor Strava/Garmin
import { $, fmt, toast, log } from './state.js';

const KZ = 110574;
export const toLatLon = (x, z, o = [50.8166, 5.1866]) => [-z / KZ + o[0], x / (111320 * Math.cos(o[0] * Math.PI / 180)) + o[1]];

/* ---------- opslag ---------- */
let dbP = null;
function db() {
  if (!dbP) dbP = new Promise((res, rej) => { const r = indexedDB.open('cyclecircle', 1); r.onupgradeneeded = () => r.result.createObjectStore('rides', { keyPath: 'id' }); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  return dbP;
}
async function tx(mode, fn) { const d = await db(); return new Promise((res, rej) => { const t = d.transaction('rides', mode); const st = t.objectStore('rides'); const out = fn(st); t.oncomplete = () => res(out && out.result); t.onerror = () => rej(t.error); }); }
export const putRide = r => tx('readwrite', s => s.put(r));
export const getRide = id => tx('readonly', s => s.get(id));
export const delRide = id => tx('readwrite', s => s.delete(id));
export const allRides = () => tx('readonly', s => s.getAll());

/* ---------- huidige rit ---------- */
export const rec = { cur: null, lastT: 0, saveT: 0 };
export function startRide(world, geo) { rec.cur = { id: Date.now(), start: Date.now(), world, geo, s: [], up: 0, flags: {} }; rec.lastT = 0; }
// één sample per seconde
export function sample(now, d) {
  if (!rec.cur || now - rec.lastT < 1000) return;
  rec.lastT = now;
  rec.cur.s.push([Date.now(), Math.round(d.p), Math.round(d.c), d.hr || 0, +d.v.toFixed(2), +d.dist.toFixed(1), +d.alt.toFixed(1), d.lat == null ? null : +d.lat.toFixed(6), d.lon == null ? null : +d.lon.toFixed(6)]);
  rec.cur.up = d.climb;
  if (now - rec.saveT > 30000) { rec.saveT = now; saveCur(); }
}
export async function saveCur() {
  const r = rec.cur; if (!r || r.s.length < 30) return false;
  try { await putRide(summarize(r)); return true; } catch (e) { log('Rit opslaan mislukt: ' + e.message); return false; }
}
export async function finishRide() { const r = rec.cur, ok = await saveCur(); rec.cur = null; return ok ? summarize(r) : false; }
export const ridesUI = { open: null };
// rit weggooien zonder bewaren (ook de tussentijds bewaarde kopie)
export async function discardRide() { const r = rec.cur; rec.cur = null; if (r) try { await delRide(r.id); } catch (e) { } }
export function downloadFit(r) {
  const d = new Date(r.start);
  download(toFIT(r), `cyclecircle-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.fit`);
  toast('FIT-bestand gedownload. Upload het op strava.com/upload/select of in Garmin Connect.', 6000);
}

function summarize(r) {
  const s = r.s, n = s.length; let pw = 0, hr = 0, hn = 0, cd = 0, cn = 0, mp = 0, mh = 0;
  for (const x of s) { pw += x[1]; mp = Math.max(mp, x[1]); if (x[3]) { hr += x[3]; hn++; mh = Math.max(mh, x[3]); } if (x[2]) { cd += x[2]; cn++; } }
  return { ...r, dur: n, dist: s[n - 1][5] - s[0][5], avgP: Math.round(pw / n), maxP: mp, avgHr: hn ? Math.round(hr / hn) : 0, maxHr: mh, avgCad: cn ? Math.round(cd / cn) : 0, kj: Math.round(pw / 1000) };
}

/* ---------- FIT-bestand ---------- */
const CRC = [0x0000, 0xCC01, 0xD801, 0x1400, 0xF001, 0x3C00, 0x2800, 0xE401, 0xA001, 0x6C00, 0x7800, 0xB401, 0x5000, 0x9C01, 0x8801, 0x4400];
function crc16(bytes, crc = 0) {
  for (const b of bytes) {
    let t = CRC[crc & 0xF]; crc = (crc >> 4) & 0x0FFF; crc = crc ^ t ^ CRC[b & 0xF];
    t = CRC[crc & 0xF]; crc = (crc >> 4) & 0x0FFF; crc = crc ^ t ^ CRC[(b >> 4) & 0xF];
  }
  return crc;
}
const T = { enum: [0x00, 1], u8: [0x02, 1], u16: [0x84, 2], s32: [0x85, 4], u32: [0x86, 4], u32z: [0x8C, 4] };
const INV = { enum: 0xFF, u8: 0xFF, u16: 0xFFFF, s32: 0x7FFFFFFF, u32: 0xFFFFFFFF, u32z: 0 };
const fitTime = ms => Math.round(ms / 1000) - 631065600;
class FitWriter {
  constructor() { this.b = []; this.defs = {}; }
  def(local, glob, fields) {
    this.defs[local] = fields;
    this.b.push(0x40 | local, 0, 0, glob & 0xFF, glob >> 8, fields.length);
    for (const [num, type] of fields) this.b.push(num, T[type][1], T[type][0]);
  }
  msg(local, vals) {
    this.b.push(local);
    this.defs[local].forEach(([, type], i) => {
      let v = vals[i]; if (v == null || Number.isNaN(v)) v = INV[type];
      const size = T[type][1];
      if (type === 's32') v = v | 0; else v = Math.max(0, Math.round(v));
      for (let k = 0; k < size; k++) this.b.push((v >>> (8 * k)) & 0xFF);
    });
  }
  bytes() {
    const data = new Uint8Array(this.b), h = new Uint8Array(14), dv = new DataView(h.buffer);
    h[0] = 14; h[1] = 0x20; dv.setUint16(2, 2132, true); dv.setUint32(4, data.length, true); h.set([0x2E, 0x46, 0x49, 0x54], 8);
    dv.setUint16(12, crc16(h.subarray(0, 12)), true);
    const out = new Uint8Array(14 + data.length + 2); out.set(h); out.set(data, 14);
    const c = crc16(out.subarray(0, 14 + data.length)); out[out.length - 2] = c & 0xFF; out[out.length - 1] = c >> 8;
    return out;
  }
}
const semi = deg => Math.round(deg * 2147483648 / 180);
export function toFIT(r) {
  const s = r.s, f = new FitWriter(), t0 = fitTime(s[0][0]), t1 = fitTime(s[s.length - 1][0]), dur = s.length, dist = (s[s.length - 1][5] - s[0][5]);
  f.def(0, 0, [[0, 'enum'], [1, 'u16'], [2, 'u16'], [3, 'u32z'], [4, 'u32']]);
  f.msg(0, [4, 255, 0, r.id % 4294967295, t0]);
  f.def(1, 21, [[253, 'u32'], [0, 'enum'], [1, 'enum']]);
  f.msg(1, [t0, 0, 0]);
  f.def(2, 20, [[253, 'u32'], [0, 's32'], [1, 's32'], [2, 'u16'], [3, 'u8'], [4, 'u8'], [5, 'u32'], [6, 'u16'], [7, 'u16']]);
  for (const x of s) f.msg(2, [fitTime(x[0]), x[7] == null ? null : semi(x[7]), x[8] == null ? null : semi(x[8]), (x[6] + 500) * 5, x[3] || null, Math.min(254, x[2]), (x[5] - s[0][5]) * 100, x[4] * 1000, x[1]]);
  f.msg(1, [t1, 0, 4]);
  f.def(3, 19, [[253, 'u32'], [2, 'u32'], [7, 'u32'], [8, 'u32'], [9, 'u32'], [0, 'enum'], [1, 'enum'], [19, 'u16'], [15, 'u8'], [25, 'enum'], [39, 'enum']]);
  f.msg(3, [t1, t0, dur * 1000, dur * 1000, dist * 100, 9, 1, r.avgP, r.avgHr || null, 2, 58]);
  f.def(4, 18, [[253, 'u32'], [2, 'u32'], [7, 'u32'], [8, 'u32'], [9, 'u32'], [5, 'enum'], [6, 'enum'], [20, 'u16'], [21, 'u16'], [16, 'u8'], [17, 'u8'], [18, 'u8'], [22, 'u16'], [25, 'u16'], [26, 'u16'], [0, 'enum'], [1, 'enum'], [11, 'u16']]);
  f.msg(4, [t1, t0, dur * 1000, dur * 1000, dist * 100, 2, 58, r.avgP, r.maxP, r.avgHr || null, r.maxHr || null, r.avgCad, Math.round(r.up || 0), 0, 1, 8, 1, r.kj]);
  f.def(5, 34, [[253, 'u32'], [0, 'u32'], [1, 'u16'], [2, 'enum'], [3, 'enum'], [4, 'enum'], [5, 'u32']]);
  const tz = -new Date(s[0][0]).getTimezoneOffset() * 60;
  f.msg(5, [t1, dur * 1000, 1, 0, 26, 1, t1 + tz]);
  return f.bytes();
}
function download(bytes, name) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.ant.fit' }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/* ---------- overzicht ---------- */
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dur = s => { const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return h ? h + ' u ' + String(m).padStart(2, '0') : m + ' min'; };
export async function renderRides() {
  const box = $('rideList');
  let list = [];
  try { list = (await allRides()).sort((a, b) => b.start - a.start); } catch (e) { box.textContent = 'Ritten kunnen hier niet bewaard worden.'; return; }
  if (!list.length) { box.innerHTML = '<p>Nog geen ritten. Een rit wordt bewaard vanaf 30 seconden fietsen.</p>'; return; }
  const tot = list.reduce((a, r) => (a.km += r.dist / 1000, a.t += r.dur, a.hm += r.up || 0, a), { km: 0, t: 0, hm: 0 });
  box.innerHTML = `<div class="tot"><div><b class="num">${fmt(tot.km, 0)}</b><small>km totaal</small></div><div><b class="num">${dur(tot.t)}</b><small>gefietst</small></div><div><b class="num">${fmt(tot.hm, 0)}</b><small>hoogtemeters</small></div><div><b class="num">${list.length}</b><small>ritten</small></div></div>` +
    list.map(r => `<div class="ride"><div data-open="${r.id}" role="button" tabindex="0"><b>${esc(new Date(r.start).toLocaleDateString('nl-BE', { weekday: 'short', day: 'numeric', month: 'short' }))} · ${esc(r.world)}</b>
      <span>${fmt(r.dist / 1000, 1)} km · ${dur(r.dur)} · ${r.avgP} W gem.${r.avgHr ? ' · ' + r.avgHr + ' bpm' : ''} · ${Math.round(r.up || 0)} hm</span></div>
      <button data-fit="${r.id}">FIT</button><button data-del="${r.id}" aria-label="Rit verwijderen">✕</button></div>`).join('');
  box.querySelectorAll('[data-fit]').forEach(b => b.onclick = async () => {
    downloadFit(await getRide(+b.dataset.fit));
  });
  box.querySelectorAll('[data-open]').forEach(b => b.onclick = () => ridesUI.open && ridesUI.open(+b.dataset.open));
  box.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => { if (b.dataset.sure) { await delRide(+b.dataset.del); renderRides(); } else { b.dataset.sure = 1; b.textContent = 'Zeker?'; } });
}
