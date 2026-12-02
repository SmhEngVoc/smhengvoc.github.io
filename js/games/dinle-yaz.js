// Oyun 8: Dinle ve Yaz — kelime sesli okunur, duyduğunu yaz
import { h, mount } from '../ui.js';
import { go } from '../app.js';
import { getProfile } from '../sb.js';
import { speak, speechSettings } from '../speech.js';
import { setupScreen, gameTop } from '../game.js';
import { runTyping, resumeTyping } from './typing.js';

const GAME = {
  id: 'dinle_yaz',
  title: 'Dinle ve Yaz',
  icon: '🎧',
  desc: 'Kelimeyi dinle ve yaz. İstediğin kadar tekrar dinleyebilirsin; ipucu bir harf açar, pas hakkın 3. Bu oyunda istatistik tutulmaz.',
  fields: ['levels', 'cats', 'age', 'count'],
  types: ['en_tr'],
};

export async function dinleYazScreen(p) {
  const me = await getProfile();
  if (!me) return go('giris');
  if (p?.resume) return resumeTyping(TYPING, me, () => dinleYazScreen());
  if (!('speechSynthesis' in window)) {
    return mount(gameTop(GAME.title), h('div', { class: 'msg error' },
      'Bu tarayıcı sesli okumayı desteklemiyor. Dinle ve Yaz için Chrome, Edge ya da Safari\'nin güncel bir sürümünü kullan.'));
  }
  setupScreen({ ...GAME, onStart: (cfg, words, data) => runTyping(TYPING, cfg, words, data, me) }, me);
}

// Yavaş dinleme: ayardan bağımsız olarak bir kerelik yavaş okur
function speakSlow(text) {
  const old = speechSettings.rate;
  speechSettings.rate = 'slow';
  speak(text, 'en');
  speechSettings.rate = old;
}

const TYPING = {
  id: GAME.id,
  title: GAME.title,
  restart: () => dinleYazScreen(),
  initialReveal: () => new Set(),
  prompt(w) {
    return [
      h('div', { class: 'q-label' }, 'Duyduğun kelimeyi yaz'),
      h('div', { class: 'listen-btns' },
        h('button', { class: 'listen', type: 'button', onclick: () => speak(w.en, 'en') }, '🔊', h('small', {}, 'Dinle')),
        h('button', { class: 'listen slow', type: 'button', onclick: () => speakSlow(w.en) }, '🐢', h('small', {}, 'Yavaş dinle'))),
    ];
  },
  onShow: (w) => setTimeout(() => speak(w.en, 'en'), 300),
};
