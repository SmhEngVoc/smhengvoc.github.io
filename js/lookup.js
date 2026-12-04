// Webde bak: kelimeyi ya da cümleyi sözlük / çeviri sitelerinde yeni sekmede açar (AI yok, anahtar yok)
import { h } from './ui.js';
import { currentWord, pauseGameClock, resumeGameClock } from './feedback.js';

const enc = encodeURIComponent;
const slug = (s) => enc(s.trim().toLowerCase().replace(/\s+/g, '-'));
const WORD_SITES = [
  ['Google Çeviri', (s) => `https://translate.google.com/?sl=en&tl=tr&text=${enc(s)}&op=translate`],
  ['Tureng', (s) => `https://tureng.com/tr/turkce-ingilizce/${enc(s.trim())}`],
  ['Cambridge', (s) => `https://dictionary.cambridge.org/dictionary/english-turkish/${slug(s)}`],
  ['Telaffuz (YouGlish)', (s) => `https://youglish.com/pronounce/${enc(s.trim())}/english`],
  ['Google', (s) => `https://www.google.com/search?q=${enc(`"${s.trim()}" ne demek`)}`],
];
const SENT_SITES = [
  ['Google Çeviri', (s) => `https://translate.google.com/?sl=en&tl=tr&text=${enc(s)}&op=translate`],
  ['DeepL', (s) => `https://www.deepl.com/translator#en/tr/${enc(s.replace(/\//g, '\\/'))}`],
];
const links = (sites, text) => h('div', { class: 'look-links' }, sites.map(([name, url]) =>
  h('a', { class: 'look-link', href: url(text), target: '_blank', rel: 'noopener noreferrer' }, name, ' ↗')));

export function openLookup(w, sentences = []) {
  pauseGameClock();
  const close = () => { bg.remove(); document.removeEventListener('keydown', esc); resumeGameClock(); refresh(); };
  const esc = (e) => { if (e.key === 'Escape') close(); };
  const own = h('textarea', { rows: 2, maxlength: 1000, placeholder: 'Merak ettiğin kelimeyi ya da cümleyi yaz…', 'aria-label': 'Çevrilecek metin' });
  const ownBtns = h('div', { class: 'look-links' }, SENT_SITES.map(([name, url]) =>
    h('button', { type: 'button', class: 'look-link', onclick: () => {
      const t = own.value.trim();
      if (!t) return own.focus();
      window.open(url(t), '_blank', 'noopener');
    } }, name, ' ↗')));
  const ex = [...sentences, ...(w?.examples || []).slice(0, 3)].filter(Boolean);
  const box = h('div', { class: 'modal tag-modal look-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Webde bak' },
    h('div', { class: 'tag-head' },
      h('div', { class: 'grow' }, h('b', { class: 'tag-word' }, '🔎 ', w ? w.en : 'Cümleyi webde bak'),
        w ? h('div', { class: 'muted small' }, (w.tr || []).join(', ')) : null),
      h('button', { class: 'btn ghost small', type: 'button', onclick: close }, 'Kapat')),
    w ? h('div', { class: 'look-sec' }, h('div', { class: 'look-label' }, 'Kelime'), links(WORD_SITES, w.en)) : null,
    ex.length ? h('div', { class: 'look-sec' }, h('div', { class: 'look-label' }, w ? 'Örnek cümleler' : 'Cümle'),
      ex.map((s) => h('div', { class: 'look-ex' }, h('p', {}, s), links(SENT_SITES, s)))) : null,
    h('div', { class: 'look-sec' }, h('div', { class: 'look-label' }, 'Kendin yaz'), own, ownBtns),
    h('p', { class: 'muted small', style: 'margin:10px 0 0' }, 'Bağlantılar yeni sekmede açılır; oyunun süresi bu pencere açıkken durur.'));
  const bg = h('div', { class: 'modal-bg', onclick: (e) => e.target === bg && close() }, box);
  document.body.append(bg);
  document.addEventListener('keydown', esc);
}

// Kelimesi olmayan oyunlar (Cümle Tamamlama) bakılacak cümleyi bildirir; el ekrandan kalkınca geçersiz
let sctx = null;
export function setLookupSentence(text, el) { sctx = text ? { text, el } : null; refresh(); }
const liveSentence = () => (sctx?.el?.isConnected ? sctx.text : null);

// Oyunlarda o anki kelime (ya da cümle) varken görünen 🔎 düğmesi (misafirler dahil)
let fab;
export function lookFab() {
  fab = h('button', {
    type: 'button', class: 'look-fab', hidden: true, 'aria-label': 'Bu kelimeyi webde bak', title: 'Webde bak (sözlük, çeviri)',
    onclick: () => {
      const w = currentWord(), s = liveSentence();
      if (w) openLookup(w); else if (s) openLookup(null, [s]);
    },
  }, '🔎');
  setInterval(refresh, 500);
  return fab;
}
function refresh() {
  if (!fab) return;
  fab.hidden = !(currentWord() || liveSentence()) || !!document.querySelector('.modal-bg');
}
