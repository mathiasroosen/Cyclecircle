// Gedeelde toestand en kleine hulpfuncties
export const $ = id => document.getElementById(id);
export const fmt = (n, d = 0) => n.toLocaleString('nl-NL', { minimumFractionDigits: d, maximumFractionDigits: d });

const logLines = [];
export function log(t) {
  const ts = new Date().toLocaleTimeString('nl-NL');
  logLines.push(ts + '  ' + t);
  if (logLines.length > 120) logLines.shift();
  const el = $('log');
  if (el) { el.textContent = logLines.join('\n'); el.scrollTop = 1e9; }
  console.log(t);
}

let toastT;
export function toast(msg, ms = 5000) {
  const t = $('toast');
  // boven een open venster tonen, anders valt de melding erachter
  const d = [...document.querySelectorAll('dialog[open]')].pop(); (d || document.body).appendChild(t);
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('show'), ms);
}

export function setChip(id, state, text) {
  const el = $(id);
  el.className = 'chip ' + (state || '');
  el.querySelector('span').textContent = text;
}

export const store = {
  get(k, d) { try { const v = localStorage.getItem('cc_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('cc_' + k, JSON.stringify(v)); } catch (e) { } },
};

// Live sensordata
export const live = { power: 0, cadence: 0, hr: 0, src: '', powerAt: 0, cadAt: 0, hrAt: 0, hasPower: false, demo: false };

// Mapillary client token (publiek bedoeld, alleen lezen)
const MLY_TOKEN = 'MLY|30546098788310060|052677a8d2550643412df88677689194';

// Instellingen
export const SP_CLIENT = 'e0920df9d4df45c68157dc4fe900e7be';

export const cfg = {
  weight: store.get('weight', 76),      // renner (kg)
  ftp: store.get('ftp', 200),           // functioneel drempelvermogen (W)
  photo: store.get('photo', true),     // luchtfoto's over het eigen 3D-reliëf
  erg: store.get('erg', true),          // slimme trainer volgt doelvermogen
  bike: 10,                             // fiets (kg)
  lvl: store.get('lvl', 5),
  // Google 3D is de standaardwereld (eenmalig omgezet op 13/12/2026)
  route: store.get('g3d', false) ? store.get('route', 4) : (store.set('g3d', true), store.set('route', 4), 4),
  sim: store.get('sim', false),
  // Sleutel van project cyclecircle-517616: alleen Map Tiles API en alleen op mathiasroosen.github.io
  gkey: store.get('gkey', '') || 'AIzaSyC9hJReufeAkkzH4WHdiMuXmM9ex1rVVHI',
  quality: store.get('quality', 'hoog'),
  facades: store.get('facades', true),
  mobj: store.get('mobj', true),        // echte straatobjecten (Mapillary-kaartdata)  // echte gevelfoto's (Mapillary) op de eigen 3D-stad
  mly: store.get('mly', '') || MLY_TOKEN,
  // Client ID van Mathias' eigen Spotify developer-app (redirect = Pages-URL); een Client ID is geen geheim (PKCE)
  spClient: store.get('spClient', '') || SP_CLIENT,
};

export function estPower(cad) {
  return cad < 5 ? 0 : cad * (0.6 + 0.25 * cfg.lvl) * (0.7 + 0.3 * cad / 90);
}
