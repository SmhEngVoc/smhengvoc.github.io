// Webde bak: kelimeyi ya da cümleyi sözlük / çeviri sitelerinde yeni sekmede açar (AI yok, anahtar yok)
import { h, toast } from './ui.js';
import { sb, getProfile, trError } from './sb.js';
import { currentWord, pauseGameClock, resumeGameClock, deletedWords, skipCurrent } from './feedback.js';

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
  if (w?.id) adminTools(w, box, close);
}

// Yönetici: o an çıkan kelimeyi oyundan çıkmadan sil (iki adımlı onay)
async function adminTools(w, box, close) {
  const me = await getProfile().catch(() => null);
  if (!me?.isAdmin || !box.isConnected) return;
  box.insertBefore(h('div', { class: 'look-sec look-admin' }, h('div', { class: 'look-label' }, '🛠️ Yönetici'),
    h('div', { class: 'look-links' }, ...adminDeleteBtn(w, close))), box.lastChild);
}

// Silme düğmesi + açıklama (🔎 penceresi ve Önceki soru penceresi kullanır). onDone: silindikten sonra
export function adminDeleteBtn(w, onDone) {
  const del = h('button', { type: 'button', class: 'btn danger small' }, '🗑 Bu kelimeyi sil');
  const note = h('span', { class: 'muted small' }, 'Kullanıcı istatistikleri de silinir.');
  let armed = false;
  del.addEventListener('click', async () => {
    if (deletedWords.has(w.id)) return;
    if (!armed) { armed = true; del.textContent = `Emin misin? "${w.en}" silinsin`; note.textContent = 'Geri alınamaz. Onaylamak için tekrar dokun.'; return; }
    del.disabled = true;
    const { error } = await sb.from('words').delete().eq('id', w.id);
    if (error) { del.disabled = false; return toast(trError(error), 4000); }
    deletedWords.add(w.id);
    const live = currentWord()?.id === w.id;
    onDone?.();
    toast(`🗑 "${w.en}" silindi.`);
    document.querySelectorAll('.feed-card').forEach((c) => c.getAttribute('aria-label') === w.en && c.classList.add('fc-deleted'));
    if (live) skipCurrent();
  });
  if (deletedWords.has(w.id)) { del.disabled = true; del.textContent = '🗑 Silindi'; }
  return [del, note];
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
