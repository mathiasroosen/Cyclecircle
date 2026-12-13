// Stemcoach: korte Nederlandse meldingen via de spraak van het toestel
import { store } from './state.js';

const synth = window.speechSynthesis;
let voice = null, lastAt = 0, lastText = '';
function pickVoice() {
  if (!synth) return; const vs = synth.getVoices();
  voice = vs.find(v => /nl[-_]BE/i.test(v.lang)) || vs.find(v => /^nl/i.test(v.lang)) || null;
}
if (synth) { pickVoice(); synth.onvoiceschanged = pickVoice; }
export const voiceOn = () => store.get('voice', true) && !!synth;
// prio 2 onderbreekt wat bezig is, prio 1 wacht in de rij, prio 0 valt weg als er net iets gezegd is
export function say(text, prio = 1) {
  if (!voiceOn() || !text) return;
  const now = performance.now();
  if (text === lastText && now - lastAt < 8000) return;
  if (prio === 0 && (synth.speaking || now - lastAt < 4000)) return;
  if (prio === 2) synth.cancel();
  const u = new SpeechSynthesisUtterance(text); u.lang = voice ? voice.lang : 'nl-BE'; if (voice) u.voice = voice; u.rate = 1.05; u.volume = .9;
  synth.speak(u); lastAt = now; lastText = text;
}
// getallen leesbaar voor de spraak
export const kmTxt = m => m >= 1000 ? (Math.round(m / 100) / 10).toString().replace('.', ',') + ' kilometer' : Math.round(m / 10) * 10 + ' meter';
export const durTxt = s => s >= 60 ? (s % 60 ? Math.floor(s / 60) + ' minuten ' + Math.round(s % 60) + ' seconden' : s / 60 + (s === 60 ? ' minuut' : ' minuten')) : Math.round(s) + ' seconden';
