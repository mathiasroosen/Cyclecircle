// Bluetooth: FTMS, Cycling Power, Speed & Cadence, hartslag
import { $, log, toast, setChip, live, cfg } from './state.js';

const S = { FTMS: 0x1826, CP: 0x1818, CSC: 0x1816, HR: 0x180d };
const C = { BIKE: 0x2ad2, FTMS_CP: 0x2ad9, CPM: 0x2a63, CSCM: 0x2a5b, HRM: 0x2a37 };
let bikeDev = null, hrDev = null, ftmsCtl = null, cpLog = 0;
export const bt = { onConnected: null };

const hex = v => [...new Uint8Array(v.buffer)].map(b => b.toString(16).padStart(2, '0')).join(' ');

function btCheck() {
  if (!navigator.bluetooth) {
    toast('Bluetooth is niet beschikbaar in deze browser. Gebruik Chrome op Android en open de app via https.', 8000);
    log('navigator.bluetooth ontbreekt');
    return false;
  }
  return true;
}
function btErr(e) {
  log('Fout: ' + e.name + ' - ' + e.message);
  if (e.name === 'NotFoundError') { toast('Geen apparaat gekozen. Staat de fiets aan en is de Sense Sports-app gesloten? Probeer anders "Alle apparaten tonen".'); return; }
  if (e.name === 'SecurityError' || /permissions policy|disallowed|not allowed/i.test(e.message)) {
    toast('Bluetooth wordt geblokkeerd in deze weergave. Open Cyclecircle via mathiasroosen.github.io/Cyclecircle in Chrome.', 10000); return;
  }
  toast('Verbinden mislukt: ' + e.message);
}

export async function connectBike(all) {
  if (!btCheck()) return;
  const opt = [S.FTMS, S.CP, S.CSC, S.HR, 'device_information'];
  try {
    setChip('sBike', 'wait', 'Fiets zoeken…');
    const dev = await navigator.bluetooth.requestDevice(all
      ? { acceptAllDevices: true, optionalServices: opt }
      : { filters: [{ services: [S.FTMS] }, { services: [S.CP] }, { services: [S.CSC] }, { namePrefix: 'Sense' }, { namePrefix: 'SENSE' }, { namePrefix: 'HaoBoo' }], optionalServices: opt });
    bikeDev = dev; log('Gekozen: ' + (dev.name || 'naamloos'));
    dev.addEventListener('gattserverdisconnected', () => {
      setChip('sBike', '', 'Fiets losgekoppeld'); log('Fiets losgekoppeld');
      toast('Verbinding met de fiets verbroken. Open het menu om opnieuw te verbinden.');
    });
    const gatt = await dev.gatt.connect(); log('GATT verbonden');
    const svcs = await gatt.getPrimaryServices().catch(() => []);
    log('Services: ' + (svcs.map(s => s.uuid.slice(4, 8)).join(', ') || 'onbekend'));
    const has = u => svcs.some(s => s.uuid === BluetoothUUID.getService(u));
    let used = '';
    if (has(S.FTMS) || !svcs.length) { try { await startFTMS(gatt); used = 'FTMS'; } catch (e) { log('FTMS niet bruikbaar: ' + e.message); } }
    if (!used && has(S.CP)) { try { await startCP(gatt); used = 'Cycling Power'; } catch (e) { log('CP niet bruikbaar: ' + e.message); } }
    if (!used && has(S.CSC)) { try { await startCSC(gatt); used = 'Snelheid/cadans'; } catch (e) { log('CSC niet bruikbaar: ' + e.message); } }
    if (used === 'Cycling Power' && has(S.CSC)) { try { await startCSC(gatt, true); } catch (e) { log('CSC-cadans niet bruikbaar: ' + e.message); } }
    if (has(S.HR) && !hrDev) { try { await startHR(gatt); log('Hartslag via fiets'); } catch (e) { } }
    if (!used) {
      setChip('sBike', '', 'Geen bruikbare data');
      toast('Verbonden, maar de fiets stuurt geen vermogen of cadans via een standaardprofiel. Stuur me de regel met "Services" uit het logboek.', 12000);
      return;
    }
    live.src = used; live.demo = false;
    setChip('sBike', 'on', (dev.name || 'Fiets') + ' · ' + used);
    toast('Verbonden met ' + (dev.name || 'de fiets') + '. Begin met trappen!', 3500);
    bt.onConnected && bt.onConnected();
  } catch (e) { setChip('sBike', '', 'Fiets niet verbonden'); btErr(e); }
}

async function startFTMS(gatt) {
  const s = await gatt.getPrimaryService(S.FTMS);
  const ch = await s.getCharacteristic(C.BIKE);
  ch.addEventListener('characteristicvaluechanged', e => parseFTMS(e.target.value));
  await ch.startNotifications(); log('FTMS Indoor Bike Data actief');
  try {
    ftmsCtl = await s.getCharacteristic(C.FTMS_CP);
    await ftmsCtl.startNotifications();
    ftmsCtl.addEventListener('characteristicvaluechanged', e => log('FTMS antwoord: ' + hex(e.target.value)));
    await ftmsCtl.writeValueWithResponse(new Uint8Array([0x00]));
    log('FTMS besturing aangevraagd');
  } catch (e) { ftmsCtl = null; log('Geen FTMS-besturing (normaal bij spinningfietsen)'); }
}
function parseFTMS(v) {
  let o = 0; const f = v.getUint16(o, true); o += 2; const now = performance.now(); let cad = null, pw = null, hr = null;
  if (!(f & 1)) o += 2;
  if (f & 2) o += 2;
  if (f & 4) { cad = v.getUint16(o, true) / 2; o += 2; }
  if (f & 8) o += 2;
  if (f & 16) o += 3;
  if (f & 32) o += 2;
  if (f & 64) { pw = v.getInt16(o, true); o += 2; }
  if (f & 128) o += 2;
  if (f & 256) o += 5;
  if (f & 512) { hr = v.getUint8(o); o += 1; }
  if (cad != null) { live.cadence = cad; live.cadAt = now; }
  if (pw != null) { live.power = Math.max(0, pw); live.powerAt = now; live.hasPower = true; }
  if (hr && !hrDev) { live.hr = hr; live.hrAt = now; }
}
async function startCP(gatt) {
  const s = await gatt.getPrimaryService(S.CP); const ch = await s.getCharacteristic(C.CPM);
  let last = null;
  ch.addEventListener('characteristicvaluechanged', e => {
    const v = e.target.value;
    if (cpLog < 5) { cpLog++; log('CP data: ' + hex(v)); }
    let o = 0; const f = v.getUint16(o, true); o += 2; const now = performance.now();
    live.power = Math.max(0, v.getInt16(o, true)); o += 2; live.powerAt = now; live.hasPower = true;
    if (f & 1) o += 1; if (f & 4) o += 2; if (f & 16) o += 6;
    if (f & 32) { const rev = v.getUint16(o, true), t = v.getUint16(o + 2, true); last = crank(last, rev, t, now); }
  });
  await ch.startNotifications(); log('Cycling Power actief');
}
async function startCSC(gatt, cadOnly) {
  const s = await gatt.getPrimaryService(S.CSC); const ch = await s.getCharacteristic(C.CSCM);
  let last = null, n = 0;
  ch.addEventListener('characteristicvaluechanged', e => {
    const v = e.target.value; if (n < 3) { n++; log('CSC data: ' + hex(v)); }
    let o = 0; const f = v.getUint8(o); o += 1; const now = performance.now();
    if (f & 1) o += 6;
    if (f & 2) { const rev = v.getUint16(o, true), t = v.getUint16(o + 2, true); last = crank(last, rev, t, now); }
  });
  await ch.startNotifications(); log(cadOnly ? 'Cadans via CSC actief' : 'Snelheid/cadans actief (vermogen wordt geschat)');
}
function crank(last, rev, t, now) {
  if (last) {
    const dr = (rev - last.rev + 65536) % 65536, dt = ((t - last.t + 65536) % 65536) / 1024;
    if (dr > 0 && dt > 0) { const c = 60 * dr / dt; if (c < 250) { live.cadence = c; live.cadAt = now; } }
    else if (now - last.at > 2500) { live.cadence = 0; live.cadAt = now; }
    if (dr === 0 && dt === 0) return last;
  }
  return { rev, t, at: now };
}

export async function connectHR() {
  if (!btCheck()) return;
  try {
    setChip('sHr', 'wait', 'Hartslag zoeken…');
    const dev = await navigator.bluetooth.requestDevice({ filters: [{ services: [S.HR] }] });
    hrDev = dev;
    dev.addEventListener('gattserverdisconnected', () => { hrDev = null; setChip('sHr', '', 'Hartslag losgekoppeld'); });
    const gatt = await dev.gatt.connect(); await startHR(gatt);
    setChip('sHr', 'on', dev.name || 'Hartslag'); log('Hartslagband: ' + dev.name);
    bt.onConnected && bt.onConnected();
  } catch (e) { setChip('sHr', '', 'Geen hartslag'); btErr(e); }
}
async function startHR(gatt) {
  const s = await gatt.getPrimaryService(S.HR); const ch = await s.getCharacteristic(C.HRM);
  ch.addEventListener('characteristicvaluechanged', e => {
    const v = e.target.value; const f = v.getUint8(0);
    live.hr = f & 1 ? v.getUint16(1, true) : v.getUint8(1); live.hrAt = performance.now();
  });
  await ch.startNotifications();
}

let lastGrade = null, lastGradeAt = 0, ergW = null, ergAt = 0;
export const hasControl = () => !!ftmsCtl;
// ERG: de trainer houdt zelf het doelvermogen vast (FTMS op 0x05). null = ERG uit.
export async function sendPower(w) {
  if (!ftmsCtl) return;
  const now = performance.now(); w = w == null ? null : Math.round(w);
  if (w === ergW && now - ergAt < 10000) return;
  if (w != null && ergW != null && Math.abs(w - ergW) < 3 && now - ergAt < 3000) return;
  ergW = w; ergAt = now; lastGrade = null;
  if (w == null) return;
  const b = new DataView(new ArrayBuffer(3)); b.setUint8(0, 0x05); b.setInt16(1, w, true);
  try { await ftmsCtl.writeValueWithResponse(b.buffer); } catch (e) { log('Doelvermogen sturen mislukt: ' + e.message); }
}
export async function sendGrade(g) {
  if (!ftmsCtl || !cfg.sim || ergW != null) return;
  const now = performance.now(); const gi = Math.round(g * 100) / 100;
  if (gi === lastGrade || now - lastGradeAt < 2000) return;
  lastGrade = gi; lastGradeAt = now;
  const b = new DataView(new ArrayBuffer(7));
  b.setUint8(0, 0x11); b.setInt16(1, 0, true); b.setInt16(3, Math.round(gi * 100), true); b.setUint8(5, 40); b.setUint8(6, 51);
  try { await ftmsCtl.writeValueWithResponse(b.buffer); } catch (e) { log('Helling sturen mislukt: ' + e.message); }
}

// Demomodus
let demoTarget = 180, demoHr = 95;
export function setDemoAbs(w) { demoTarget = Math.max(0, Math.min(600, Math.round(w))); $('dVal').textContent = demoTarget; }
export function setDemoTarget(d) { demoTarget = Math.max(0, Math.min(600, demoTarget + d)); $('dVal').textContent = demoTarget; }
export function demoTick(dt, t) {
  const p = Math.max(0, demoTarget + Math.sin(t * 1.7) * 12 + (Math.random() - .5) * 14);
  const now = performance.now();
  live.power = p; live.hasPower = true; live.powerAt = now;
  live.cadence = demoTarget < 5 ? 0 : Math.min(115, 70 + demoTarget / 12 + Math.sin(t * .6) * 3); live.cadAt = now;
  const hrT = 70 + demoTarget * .42; demoHr += (hrT - demoHr) * Math.min(1, dt / 25);
  live.hr = Math.round(demoHr + Math.sin(t * .9)); live.hrAt = now;
}
