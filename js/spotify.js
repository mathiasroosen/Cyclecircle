// Spotify: huidig nummer, bediening en playlists (Web API, PKCE, Premium nodig)
import { $, log, toast, store, cfg, SP_CLIENT } from './state.js';

const SCOPES = 'user-read-playback-state user-modify-playback-state user-read-currently-playing playlist-read-private playlist-read-collaborative';
const redirect = () => location.origin + location.pathname;
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let tok = store.get('spTok', null); // {access, refresh, exp}

export async function spLogin() {
  const inp = document.getElementById('iSp'); if (inp) { cfg.spClient = inp.value.trim() || SP_CLIENT; localStorage.setItem('cc_spClient', JSON.stringify(cfg.spClient)); }
  const msg = document.getElementById('spMsg');
  const fail = t => { if (msg) { msg.textContent = t; msg.classList.add('show'); } toast(t, 7000); if (inp) inp.focus(); };
  if (!cfg.spClient) return fail('Vul eerst je Spotify Client ID in. Die maak je gratis aan op developer.spotify.com: Dashboard, Create app, vul de Redirect URI hieronder in en kies Web API. Kopieer daarna de Client ID hierboven.');
  if (!/^[0-9a-f]{32}$/i.test(cfg.spClient)) return fail('Deze Client ID klopt niet. Hij bestaat uit 32 tekens (cijfers en letters a tot f). Kopieer hem opnieuw uit je Spotify developer-app.');
  if (msg) msg.classList.remove('show');
  const verifier = b64(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  sessionStorage.setItem('sp_verifier', verifier);
  const q = new URLSearchParams({ client_id: cfg.spClient, response_type: 'code', redirect_uri: redirect(), code_challenge_method: 'S256', code_challenge: challenge, scope: SCOPES });
  location.href = 'https://accounts.spotify.com/authorize?' + q;
}

// Na terugkeer van Spotify de code omwisselen voor een token
export async function spHandleRedirect() {
  const p = new URLSearchParams(location.search);
  if (p.get('error')) { toast('Spotify-koppeling geannuleerd.'); history.replaceState(null, '', redirect()); return; }
  const code = p.get('code'); if (!code) return;
  history.replaceState(null, '', redirect());
  const verifier = sessionStorage.getItem('sp_verifier');
  try {
    const r = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: cfg.spClient, grant_type: 'authorization_code', code, redirect_uri: redirect(), code_verifier: verifier }),
    });
    const j = await r.json(); if (!r.ok) throw new Error(j.error_description || j.error);
    saveTok(j); toast('Spotify is gekoppeld.', 3000); log('Spotify gekoppeld');
  } catch (e) { toast('Spotify koppelen mislukt: ' + e.message, 8000); log('Spotify fout: ' + e.message); }
}
function saveTok(j) {
  tok = { access: j.access_token, refresh: j.refresh_token || (tok && tok.refresh), exp: Date.now() + (j.expires_in - 60) * 1000 };
  store.set('spTok', tok);
}
async function refresh() {
  const r = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: cfg.spClient, grant_type: 'refresh_token', refresh_token: tok.refresh }),
  });
  const j = await r.json(); if (!r.ok) { tok = null; store.set('spTok', null); throw new Error(j.error_description || 'opnieuw koppelen nodig'); }
  saveTok(j);
}
async function api(path, opt = {}) {
  if (!tok) throw new Error('niet gekoppeld');
  if (Date.now() > tok.exp) await refresh();
  const r = await fetch('https://api.spotify.com/v1' + path, { ...opt, headers: { Authorization: 'Bearer ' + tok.access, 'Content-Type': 'application/json', ...(opt.headers || {}) } });
  if (r.status === 204 || r.status === 202) return null;
  const t = await r.text(); const j = t ? JSON.parse(t) : null;
  if (!r.ok) { const m = j && j.error && j.error.message || r.status; const e = new Error(m); e.status = r.status; throw e; }
  return j;
}
export const spConnected = () => !!tok;
export function spLogout() { tok = null; store.set('spTok', null); renderNow(null); }

// Huidig nummer
let lastNow = null;
export async function spPoll() {
  if (!tok) return;
  try { const j = await api('/me/player'); lastNow = j; renderNow(j); }
  catch (e) { if (e.status === 401) spLogout(); }
}
function renderNow(j) {
  const el = $('music');
  if (!tok) { el.classList.remove('show'); return; }
  el.classList.add('show');
  const it = j && j.item;
  $('mTitle').textContent = it ? it.name : 'Niets aan het spelen';
  $('mArtist').textContent = it ? (it.artists || []).map(a => a.name).join(', ') : 'Open Spotify en kies een playlist';
  const img = it && it.album && it.album.images && it.album.images.slice(-1)[0];
  $('mArt').style.backgroundImage = img ? `url("${img.url}")` : '';
  $('mPlay').textContent = j && j.is_playing ? 'Pauze' : 'Speel';
  $('mPlay').setAttribute('aria-label', j && j.is_playing ? 'Pauzeer muziek' : 'Speel muziek');
}
async function device() {
  const d = await api('/me/player/devices');
  const list = (d && d.devices) || [];
  return list.find(x => x.is_active) || list.find(x => /tablet|smartphone/i.test(x.type)) || list[0];
}
async function withDevice(fn) {
  try { await fn(''); }
  catch (e) {
    if (e.status === 404) {
      const dv = await device().catch(() => null);
      if (!dv) { toast('Open eerst de Spotify-app op je tablet en speel kort iets af, dan kan Cyclecircle hem bedienen.', 8000); return; }
      await fn('?device_id=' + encodeURIComponent(dv.id));
    } else if (e.status === 403) toast('Spotify Premium is nodig om muziek te bedienen.');
    else toast('Spotify: ' + e.message);
  }
  setTimeout(spPoll, 600);
}
export const spToggle = () => withDevice(q => api('/me/player/' + (lastNow && lastNow.is_playing ? 'pause' : 'play') + q, { method: 'PUT' }));
export const spNext = () => withDevice(q => api('/me/player/next' + q, { method: 'POST' }));
export const spPrev = () => withDevice(q => api('/me/player/previous' + q, { method: 'POST' }));
export const spPlayList = uri => withDevice(q => api('/me/player/play' + q, { method: 'PUT', body: JSON.stringify({ context_uri: uri }) }));

export async function spPlaylists() {
  const box = $('plList'); box.textContent = 'Playlists laden…';
  try {
    const j = await api('/me/playlists?limit=50');
    box.innerHTML = (j.items || []).filter(Boolean).map(p => {
      const img = p.images && p.images.length ? p.images[p.images.length - 1].url : '';
      return `<button class="pl" data-uri="${esc(p.uri)}"><i style="background-image:url('${esc(img)}')"></i><span>${esc(p.name)}</span></button>`;
    }).join('') || 'Geen playlists gevonden.';
    box.querySelectorAll('.pl').forEach(b => b.onclick = () => { spPlayList(b.dataset.uri); $('plDlg').close(); });
  } catch (e) { box.textContent = 'Playlists laden mislukt: ' + e.message; }
}
