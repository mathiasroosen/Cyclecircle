// Echte thuismatchen van STVV via TheSportsDB (gratis sleutel toont enkel thuismatchen, precies wat we nodig hebben)
import { store, log } from './state.js';
const API = 'https://www.thesportsdb.com/api/v1/json/123/', TEAM = 135461;
const kickMs = e => { const t = Date.parse(e.strTimestamp ? e.strTimestamp + (/Z|\+/.test(e.strTimestamp) ? '' : 'Z') : e.dateEvent + 'T' + (e.strTime || '19:00:00') + 'Z'); return isFinite(t) ? t : null; };
const isHome = e => String(e.idHomeTeam) === String(TEAM) || /truiden/i.test(e.strHomeTeam || '');
export async function fixtures() {
  const c = store.get('fx', null); if (c && Date.now() - c.at < 3 * 3600e3) return c;
  const out = { at: Date.now(), next: null, last: null };
  try {
    const [n, l] = await Promise.all(['eventsnext.php', 'eventslast.php'].map(f => fetch(API + f + '?id=' + TEAM).then(r => r.ok ? r.json() : {})));
    const map = e => ({ kick: kickMs(e), home: e.strHomeTeam, away: e.strAwayTeam, hs: e.intHomeScore, as: e.intAwayScore, comp: e.strLeague });
    const nx = (n.events || []).filter(isHome).map(map).filter(e => e.kick).sort((a, b) => a.kick - b.kick);
    const ls = (l.results || []).filter(isHome).map(map).filter(e => e.kick).sort((a, b) => b.kick - a.kick);
    out.next = nx[0] || null; out.last = ls[0] || null; store.set('fx', out);
  } catch (e) { log('Matchkalender ophalen mislukt: ' + e.message); }
  return out;
}
// bezig = tussen aftrap en ongeveer 1u55 later
export function liveMatch(fx) {
  const now = Date.now();
  for (const e of [fx.last, fx.next]) if (e && now >= e.kick - 5 * 60e3 && now <= e.kick + 115 * 60e3) return e;
  return null;
}
const dag = ms => new Date(ms).toLocaleString('nl-BE', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export function fixtureText(fx) {
  const live = liveMatch(fx);
  if (live) return { live: true, t: 'Nu bezig op Stayen: ' + live.home + ' tegen ' + live.away + '. De speelminuut loopt echt mee.' };
  if (fx.next) return { live: false, t: 'Volgende thuismatch: ' + fx.next.home + ' tegen ' + fx.next.away + ', ' + dag(fx.next.kick) + '. Tot dan speelt er een oefenmatch.' };
  return { live: false, t: 'Er speelt een (gesimuleerde) match op Stayen.' };
}
