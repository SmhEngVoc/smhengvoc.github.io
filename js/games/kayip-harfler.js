// Oyun 6: Kayıp Harfler — baş ve son harf verilir, kelimeyi yaz
import { h } from '../ui.js';
import { go } from '../app.js';
import { getProfile } from '../sb.js';
import { speakBtn } from '../speech.js';
import { setupScreen, conflicts } from '../game.js';
import { runTyping, resumeTyping, isLetter, letterCount, fitsPattern } from './typing.js';

const pick = (a) => a[Math.floor(Math.random() * a.length)];

const GAME = {
  id: 'kayip_harfler',
  title: 'Kayıp Harfler',
  icon: '🧩',
  desc: 'Baş ve son harfi verilen kelimeyi yaz. Sınırsız deneme hakkın var; ipucu bir harf açar, pas hakkın 3. Bu oyunda istatistik tutulmaz.',
  fields: ['type', 'levels', 'cats', 'age', 'count'],
  types: ['tr_en', 'desc_en', 'syn'],
  extra: (w) => letterCount(w.en) >= 4,
};

export async function kayipHarflerScreen(p) {
  const me = await getProfile();
  if (!me) return go('giris');
  if (p?.resume) return resumeTyping(TYPING, me, () => kayipHarflerScreen());
  setupScreen({ ...GAME, onStart: (cfg, words, data) => runTyping(TYPING, cfg, words, data, me) }, me);
}

const TYPING = {
  id: GAME.id,
  title: GAME.title,
  restart: () => kayipHarflerScreen(),
  // Baş ve son harf açık; 10 harften uzunsa rastgele bir harf daha
  initialReveal(text) {
    const idx = [...text].map((ch, i) => (isLetter(ch) ? i : -1)).filter((i) => i >= 0);
    const set = new Set([idx[0], idx[idx.length - 1]]);
    if (idx.length > 10) set.add(pick(idx.slice(1, -1)));
    return set;
  },
  prompt(w, cfg) {
    if (cfg.type === 'tr_en') return [h('div', { class: 'q-label' }, 'İngilizcesini yaz'),
      h('div', { class: 'q-prompt' }, w.tr.join(', '), speakBtn(w.tr.join(', '), 'tr', 'big'))];
    if (cfg.type === 'desc_en') return [h('div', { class: 'q-label' }, 'Bu açıklama hangi kelimenin?'),
      h('div', { class: 'q-prompt long' }, w.description, speakBtn(w.description, 'en', 'big'))];
    const s = w.synonyms.join(', ');
    return [h('div', { class: 'q-label' }, 'Eş anlamlısını yaz'), h('div', { class: 'q-prompt' }, s, speakBtn(s, 'en', 'big'))];
  },
  // Kalıba uyan ve aynı anlamı taşıyan başka bir kelime de doğru sayılır
  accepts(typed, w, data, revealed) {
    if (!fitsPattern(typed, w.en.trim(), revealed)) return false;
    return data.words.some((o) => o.id !== w.id && o.en.toLowerCase().replace(/\s+/g, ' ').trim() === typed && conflicts(w, o));
  },
};
