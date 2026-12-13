// Stemcoach: korte Nederlandse meldingen via de spraak van het toestel.
// Kiest automatisch de natuurlijkste Nederlandse stem (online/neurale stemmen eerst), of de stem die je zelf koos.
import { store } from './state.js';

const synth = window.speechSynthesis;
let voice = null, lastAt = 0, lastText = '';
// hoe natuurlijker de stem, hoe hoger de score
function score(v) {
  let s = 0; const n = v.name.toLowerCase();
  if (/nl[-_]be/i.test(v.lang)) s += 30; else if (/^nl/i.test(v.lang)) s += 20; else return -1;
  if (/natural|neural|online|premium|enhanced|wavenet|studio/.test(n)) s += 25;
  if (/google/.test(n)) s += 15;
  if (!v.localService) s += 8;              // netwerkstemmen klinken meestal beter
  if (/espeak|compact|robot/.test(n)) s -= 30;
  return s;
}
export function dutchVoices() { return synth ? synth.getVoices().filter(v => score(v) >= 0).sort((a, b) => score(b) - score(a)) : []; }
function pickVoice() {
  const vs = dutchVoices(), want = store.get('voiceName', '');
  voice = vs.find(v => v.name === want) || vs[0] || null;
  onVoices.forEach(f => f());
}
const onVoices = [];
export const whenVoices = f => { onVoices.push(f); f(); };
if (synth) { pickVoice(); synth.addEventListener ? synth.addEventListener('voiceschanged', pickVoice) : (synth.onvoiceschanged = pickVoice); setTimeout(pickVoice, 1500); }
export const currentVoice = () => voice;
export function setVoice(name) { store.set('voiceName', name); pickVoice(); }
export const voiceOn = () => store.get('voice', true) && !!synth;

// tekst wat natuurlijker maken: komma's geven ademruimte, afkortingen voluit
const tidy = t => t.replace(/\bkm\/u\b/g, 'kilometer per uur').replace(/\bW\/kg\b/g, 'watt per kilo').replace(/(\d)W\b/g, '$1 watt').replace(/\s*!\s*/g, '! ').trim();

// prio 2 onderbreekt wat bezig is, prio 1 wacht in de rij, prio 0 valt weg als er net iets gezegd is
export function say(text, prio = 1, force = false) {
  if ((!voiceOn() && !force) || !text || !synth) return;
  const now = performance.now();
  if (!force && text === lastText && now - lastAt < 8000) return;
  if (prio === 0 && (synth.speaking || now - lastAt < 4000)) return;
  if (prio === 2) synth.cancel();
  // lange zinnen in stukjes: de pauzes klinken menselijker en Android breekt lange teksten soms af
  const parts = tidy(text).split(/(?<=[.!?])\s+/).filter(Boolean);
  for (const p of parts) {
    const u = new SpeechSynthesisUtterance(p); u.lang = voice ? voice.lang : 'nl-BE'; if (voice) u.voice = voice;
    u.rate = store.get('voiceRate', 1) * (/!$/.test(p) ? 1.04 : .98); u.pitch = store.get('voicePitch', 1) * (/!$/.test(p) ? 1.05 : 1); u.volume = 1;
    synth.speak(u);
  }
  lastAt = now; lastText = text;
}
// getallen leesbaar voor de spraak
export const kmTxt = m => m >= 1000 ? (Math.round(m / 100) / 10).toString().replace('.', ',') + ' kilometer' : Math.round(m / 10) * 10 + ' meter';
export const durTxt = s => s >= 60 ? (s % 60 ? Math.floor(s / 60) + ' minuten ' + Math.round(s % 60) + ' seconden' : s / 60 + (s === 60 ? ' minuut' : ' minuten')) : Math.round(s) + ' seconden';
