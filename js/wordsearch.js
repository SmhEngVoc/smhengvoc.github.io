// 🔍 Kelime ara — herkes (misafirler dahil) kelimeyi arayıp bilgilerini görebilir; değişiklik yapılamaz
import { h, mount } from './ui.js';
import { sb, trError } from './sb.js';
import { gameTop, wordDetails } from './game.js';
import { speakBtn } from './speech.js';

const LIMIT = 40;
const esc = (q) => q.replace(/[%_\\]/g, (m) => '\\' + m);
const low = (s) => String(s || '').toLocaleLowerCase('tr');
const COLS = 'id, en, tr, description, synonyms, types, examples, level, category_id';
let cats = null;
let lastQ = '';

const norm = (w) => ({ ...w, tr: w.tr || [], synonyms: w.synonyms || [], types: w.types || [], examples: w.examples || [] });

// Önce İngilizcesi aranan şeyle başlayanlar, sonra Türkçe anlamı eşleşenler, sonra geri kalanlar
function rank(w, q) {
  const e = low(w.en);
  if (e === q) return 0;
  if (e.startsWith(q)) return 1;
  if (w.tr.some((t) => low(t) === q)) return 2;
  if (e.includes(q)) return 3;
  if (w.tr.some((t) => low(t).includes(q))) return 4;
  if (w.synonyms.some((t) => low(t).includes(q))) return 5;
  return 6;
}

function matchNote(w, q) {
  const has = (t) => low(t).includes(q);
  if (has(w.en) || w.tr.some(has)) return null;
  const hit = [['Eş anlamlı', w.synonyms.find(has)], ['Örnek', w.examples.find(has)], ['Açıklama', has(w.description) ? w.description : null]].find(([, t]) => t);
  return hit ? h('div', { class: 'muted small wmatch' }, hit[0] + ': ' + hit[1]) : null;
}

function showWord(w) {
  const close = () => { bg.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => e.key === 'Escape' && close();
  const cat = cats?.get(w.category_id);
  const bg = h('div', { class: 'modal-bg', onclick: (e) => e.target === bg && close() },
    h('div', { class: 'modal ws-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': w.en },
      h('div', { class: 'ws-meta' },
        w.level && h('span', { class: 'chip soft' }, w.level),
        cat && h('span', { class: 'chip soft' }, '📂 ' + cat)),
      wordDetails(w),
      h('div', { class: 'modal-actions' }, h('button', { class: 'btn small', type: 'button', onclick: close }, 'Kapat'))));
  document.addEventListener('keydown', onKey);
  document.body.append(bg);
}

export async function wordSearchScreen() {
  const input = h('input', { type: 'search', class: 'grow', value: lastQ, placeholder: 'İngilizce ya da Türkçe yaz…', 'aria-label': 'Kelime ara', autocomplete: 'off', enterkeyhint: 'search' });
  const info = h('p', { class: 'muted ws-info' });
  const list = h('div', { class: 'wlist ws-list' });

  mount(
    gameTop('Kelime ara'),
    h('p', { class: 'muted' }, 'Bir kelimeyi İngilizcesi, Türkçe anlamı, eş anlamlısı ya da örnek cümlesiyle arayabilirsin. Kelimeye dokununca bütün bilgileri açılır.'),
    h('form', { class: 'toolbar ws-bar', onsubmit: (e) => { e.preventDefault(); run(); } }, input),
    info, list,
  );
  input.focus();

  if (!cats) sb.from('categories').select('id, name').then(({ data }) => { cats = new Map((data || []).map((c) => [c.id, c.name])); });

  let timer, seq = 0;
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 300); });

  async function run() {
    const raw = input.value.trim();
    lastQ = raw;
    const my = ++seq;
    if (raw.length < 2) {
      info.textContent = raw ? 'En az 2 harf yaz.' : '';
      list.replaceChildren();
      return;
    }
    info.textContent = 'Aranıyor…';
    const q = esc(raw);
    const [a, b] = await Promise.all([
      sb.from('words').select(COLS).ilike('en', `${q}%`).order('en').limit(LIMIT),
      sb.from('words').select(COLS).ilike('all_txt', `%${q}%`).order('en').limit(LIMIT),
    ]);
    if (my !== seq || !list.isConnected) return; // daha yeni bir arama başladı ya da sayfadan çıkıldı
    const err = a.error || b.error;
    if (err) { info.textContent = ''; return list.replaceChildren(h('p', { class: 'msg error' }, trError(err))); }
    const seen = new Set();
    const lq = low(raw);
    const words = [...(a.data || []), ...(b.data || [])].filter((w) => !seen.has(w.id) && seen.add(w.id)).map(norm)
      .sort((x, y) => rank(x, lq) - rank(y, lq) || x.en.localeCompare(y.en, 'en'));
    info.textContent = words.length ? `${words.length}${words.length >= LIMIT ? '+' : ''} sonuç` : '';
    list.replaceChildren(...(words.length ? words.map((w) => h('div', { class: 'ws-row' },
      h('button', { class: 'wrow', type: 'button', onclick: () => showWord(w) },
        h('div', { class: 'wmain' },
          h('b', {}, w.en), ' ', h('span', { class: 'wtype' }, w.types.join(', ')),
          h('div', { class: 'muted' }, w.tr.join(', ')),
          matchNote(w, lq)),
        w.level && h('span', { class: 'chip soft' }, w.level)),
      speakBtn(w.en, 'en'))) : [h('p', { class: 'muted' }, `"${raw}" için kelime bulunamadı.`)]));
  }
  if (lastQ) run();
}
