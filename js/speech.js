// Sesli okuma: tarayıcının yerleşik konuşma özelliği (ücretsiz, cihazdaki sesleri kullanır)
import { h } from './ui.js';

const KEY = 'mme.speech';
export const speechSettings = { auto: false, rate: 'normal', accent: 'us' };
try { Object.assign(speechSettings, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch {}
export const saveSpeech = () => { try { localStorage.setItem(KEY, JSON.stringify(speechSettings)); } catch {} };

const supported = 'speechSynthesis' in window;
let voices = [];
const loadVoices = () => { voices = supported ? speechSynthesis.getVoices() : []; };
if (supported) {
  loadVoices();
  speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
}

function pickVoice(lang) {
  if (lang === 'tr') return voices.find((v) => /^tr/i.test(v.lang));
  const pref = speechSettings.accent === 'gb' ? /^en[-_]GB/i : /^en[-_]US/i;
  return voices.find((v) => pref.test(v.lang)) || voices.find((v) => /^en/i.test(v.lang));
}

// Türkçe ses cihazda yoksa Türkçe metinlerin hoparlör ikonu gizlenir
export function canSpeak(lang) {
  if (!supported) return false;
  if (lang === 'en' || !voices.length) return true; // sesler henüz yüklenmediyse varsayılan olarak göster
  return !!pickVoice(lang);
}

export function speak(text, lang = 'en') {
  if (!supported || !text) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(String(text));
  const voice = pickVoice(lang);
  if (voice) u.voice = voice;
  u.lang = voice?.lang || (lang === 'tr' ? 'tr-TR' : speechSettings.accent === 'gb' ? 'en-GB' : 'en-US');
  u.rate = speechSettings.rate === 'slow' ? 0.7 : 1;
  speechSynthesis.speak(u);
}

export const stopSpeaking = () => supported && speechSynthesis.cancel();

// Metnin yanına konan küçük hoparlör butonu
export function speakBtn(text, lang = 'en', extraClass = '') {
  if (!text || !canSpeak(lang)) return null;
  return h('button', {
    type: 'button', class: 'say ' + extraClass, 'aria-label': 'Sesli oku', title: 'Sesli oku',
    onclick: (e) => { e.stopPropagation(); e.preventDefault(); speak(text, lang); },
  }, '🔊');
}
