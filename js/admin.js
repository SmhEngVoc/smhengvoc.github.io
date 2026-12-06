// Admin paneli: kelimeler, kategoriler, Excel ile toplu yükleme
import { sb, getProfile, trError } from './sb.js';
import { h, mount, brand, toast, busy, message } from './ui.js';
import { go } from './app.js';
import { FIELDS, wordFields, showValue, sameValue, statusChip, fmtDate } from './feedback.js';

const XLSX_URL = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs';
let XLSX;
const loadXlsx = async () => (XLSX ||= await import(XLSX_URL));

const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const COLS = [
  { key: 'en',          label: 'İngilizce',          required: true },
  { key: 'tr',          label: 'Türkçe anlamlar',    required: true, list: true },
  { key: 'description', label: 'İngilizce açıklama' },
  { key: 'synonyms',    label: 'Eş anlamlılar',      list: true },
  { key: 'types',       label: 'Tür',                required: true, list: true },
  { key: 'examples',    label: 'Örnek cümleler',     list: true },
  { key: 'category',    label: 'Kategori' },
  { key: 'level',       label: 'Seviye',             required: true },
];
// Excel'de başlık farklı yazılmışsa da tanıyalım
const ALIASES = {
  en: ['ingilizce', 'ingilizcesi', 'kelime', 'english', 'word'],
  tr: ['türkçeanlamlar', 'türkçe', 'türkçeanlamı', 'türkçeanlamları', 'anlam', 'anlamlar', 'anlamı'],
  description: ['ingilizceaçıklama', 'ingilizceaçıklaması', 'açıklama', 'açıklaması'],
  synonyms: ['eşanlamlılar', 'eşanlamlı', 'eşanlamlıları', 'eşanlamlısı'],
  types: ['tür', 'türü', 'türler', 'türleri'],
  examples: ['örnekcümleler', 'örnekcümle', 'örnekler', 'örnek', 'örnekcümlesi'],
  category: ['kategori', 'kategorisi'],
  level: ['seviye', 'seviyesi', 'level'],
};

const lower = (s) => String(s ?? '').trim().toLocaleLowerCase('tr');
const norm = (s) => lower(s).replace(/[^a-zçğıöşü]/g, '');
const splitList = (s) => String(s ?? '').split(';').map((x) => x.trim()).filter(Boolean);
const joinList = (a) => (a || []).join('; ');

const state = { tab: 'kelimeler', cats: [], types: [] };
const catName = (id) => state.cats.find((c) => c.id === id)?.name || '';

async function loadLookups() {
  const [c, t] = await Promise.all([
    sb.from('categories').select('id, name').order('name'),
    sb.from('word_types').select('name'),
  ]);
  state.cats = c.data || [];
  state.types = (t.data || []).map((x) => x.name);
}

// ================================================================ giriş
export async function adminScreen() {
  const me = await getProfile();
  if (!me?.isAdmin) { toast('Bu sayfa sadece admin içindir.'); return go('menu'); }
  await loadLookups();
  countPending();
  render();
}

function render() {
  ({ kelimeler: wordsTab, kategoriler: categoriesTab, cumleler: sentencesTab, havuz: poolTab, excel: excelTab, geribildirim: feedbackTab, yoneticiler: adminsTab, kullanicilar: usersTab, meydan: challengesTab, denemeler: examsTab, veritabani: dbUsageTab })[state.tab]();
}

function shell(...content) {
  const tabs = [['kelimeler', 'Kelimeler'], ['kategoriler', 'Kategoriler'], ['cumleler', 'Cümleler'],
    ['havuz', 'Edat / bağlaç havuzu'], ['excel', 'Excel ile yükle'],
    ['geribildirim', state.pending ? `Geri bildirimler (${state.pending})` : 'Geri bildirimler'], ['yoneticiler', 'Yöneticiler'], ['kullanicilar', 'Kullanıcılar'], ['meydan', 'Meydan okumalar'], ['denemeler', 'Denemeler'], ['veritabani', 'Veritabanı kullanımı']];
  mount(
    h('div', { class: 'topbar' }, brand(),
      h('button', { class: 'btn ghost small', type: 'button', onclick: () => go('menu') }, '← Menü')),
    h('h1', {}, 'Admin paneli'),
    h('div', { class: 'tabs', role: 'tablist' }, tabs.map(([id, label]) =>
      h('button', {
        type: 'button', role: 'tab', 'aria-selected': String(state.tab === id),
        class: 'tab' + (state.tab === id ? ' active' : ''),
        onclick: () => { state.tab = id; render(); },
      }, label))),
    ...content,
  );
  document.getElementById('app').classList.add('wide');
}

function select(options, value, onchange, attrs = {}) {
  const s = h('select', { ...attrs, onchange: (e) => onchange?.(e.target.value) },
    options.map(([v, label]) => h('option', { value: v, selected: String(v) === String(value) }, label)));
  return s;
}

// Onay penceresi (tarayıcının engelleyici confirm kutusu yerine)
function confirmDialog(text, okLabel = 'Evet, sil') {
  return new Promise((resolve) => {
    const close = (v) => { overlay.remove(); resolve(v); };
    const overlay = h('div', { class: 'modal-bg', onclick: (e) => e.target === overlay && close(false) },
      h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' },
        h('p', {}, text),
        h('div', { class: 'modal-actions' },
          h('button', { class: 'btn secondary small', type: 'button', onclick: () => close(false) }, 'Vazgeç'),
          h('button', { class: 'btn danger small', type: 'button', onclick: () => close(true) }, okLabel))));
    document.body.append(overlay);
  });
}

// Toplu seçim ve silme: tek tek, sayfadakilerin hepsi ya da filtreye uyan tüm kayıtlar
function bulkSelect({ table, noun, list, filtered, warn = '', done }) {
  const sel = new Set();
  let allMatching = false, total = 0, pageIds = [];
  const bar = h('div', { class: 'bulk-bar', hidden: true });
  const pageBox = h('input', { type: 'checkbox', 'aria-label': `Bu sayfadaki ${noun}lerin hepsini seç` });
  const clear = () => { sel.clear(); allMatching = false; };
  const sync = () => {
    list.querySelectorAll('input[data-id]').forEach((c) => (c.checked = allMatching || sel.has(Number(c.dataset.id))));
    const all = pageIds.length && pageIds.every((id) => allMatching || sel.has(id));
    pageBox.checked = !!all;
    pageBox.indeterminate = !all && pageIds.some((id) => sel.has(id));
  };
  const draw = () => {
    const n = allMatching ? total : sel.size;
    const pageAll = pageIds.length && pageIds.every((id) => sel.has(id));
    bar.replaceChildren(...[
      h('label', { class: 'check-line' }, pageBox, ' Bu sayfadakileri seç'),
      n ? h('b', {}, `${n} ${noun} seçildi`) : null,
      !allMatching && pageAll && total > sel.size ? h('button', {
        class: 'link-btn', type: 'button', onclick: () => { allMatching = true; sync(); draw(); },
      }, `Filtreye uyan ${total} ${noun}nin hepsini seç`) : null,
      n ? h('button', { class: 'link-btn', type: 'button', onclick: () => { clear(); sync(); draw(); } }, 'Seçimi temizle') : null,
      h('span', { class: 'grow' }),
      n ? h('button', { class: 'btn danger small', type: 'button', onclick: (e) => remove(e.currentTarget) }, `Seçilenleri sil (${n})`) : null].filter(Boolean));
  };
  pageBox.addEventListener('change', () => {
    allMatching = false;
    pageIds.forEach((id) => (pageBox.checked ? sel.add(id) : sel.delete(id)));
    sync(); draw();
  });
  const remove = async (btn) => {
    const n = allMatching ? total : sel.size;
    if (!(await confirmDialog(`${n} ${noun} kalıcı olarak silinsin mi? ${warn}`.trim(), `Evet, ${n} ${noun}yi sil`))) return;
    busy(btn, async () => {
      let ids = [...sel];
      if (allMatching) {
        ids = [];
        for (let from = 0; ; from += 1000) {
          const { data, error } = await filtered('id').order('id').range(from, from + 999);
          if (error) return toast(trError(error));
          ids.push(...data.map((x) => x.id));
          if (data.length < 1000) break;
        }
      }
      let n2 = 0;
      for (let i = 0; i < ids.length; i += 200) {
        const { error } = await sb.from(table).delete().in('id', ids.slice(i, i + 200));
        if (error) { toast(trError(error)); break; }
        n2 += Math.min(200, ids.length - i);
      }
      toast(`${n2} ${noun} silindi.`);
      clear(); done();
    });
  };
  return {
    bar, clear,
    row(id, label, content) {
      const cb = h('input', { type: 'checkbox', 'data-id': id, 'aria-label': `${label} seç` });
      cb.addEventListener('change', () => {
        if (allMatching) { allMatching = false; pageIds.forEach((x) => sel.add(x)); }
        cb.checked ? sel.add(id) : sel.delete(id);
        sync(); draw();
      });
      return h('div', { class: 'wrow-sel' }, h('label', { class: 'wcheck' }, cb), content);
    },
    setPage(ids, count) { pageIds = ids; total = count; sync(); draw(); bar.hidden = !ids.length; },
  };
}

// ================================================================ KELİMELER
const PAGE = 30;
const wq = { q: '', in: 'all_txt', level: '', cat: '', page: 0 };
const WQ_IN = [['all_txt', 'Her yerde'], ['en', 'İngilizce'], ['tr_txt', 'Türkçe anlam'], ['syn_txt', 'Eş anlamlı'], ['ex_txt', 'Örnek cümle']];

// Arama İngilizce kelimede ya da Türkçe anlamda değil de eş anlamlı, örnek cümle veya açıklamada eşleştiyse nerede olduğunu göster
function matchNote(w, q) {
  if (!q) return null;
  const low = q.toLocaleLowerCase('tr');
  const has = (t) => String(t || '').toLocaleLowerCase('tr').includes(low);
  if (has(w.en) || w.tr.some(has)) return null;
  const hit = [['Eş anlamlı', w.synonyms.find(has)], ['Örnek', (w.examples || []).find(has)], ['Açıklama', has(w.description) ? w.description : null]].find(([, t]) => t);
  return hit ? h('div', { class: 'muted small wmatch' }, hit[0] + ': ' + hit[1]) : null;
}

function wordsTab() {
  const list = h('div', { class: 'wlist' }, h('p', { class: 'muted' }, 'Yükleniyor…'));
  const info = h('p', { class: 'muted' });
  const pager = h('div', { class: 'pager' });

  const search = h('input', { type: 'search', placeholder: 'Kelime ara (İngilizce, Türkçe, eş anlam, örnek…)', value: wq.q, class: 'grow', 'aria-label': 'Kelime ara' });
  const inSel = select(WQ_IN, wq.in, (v) => { wq.in = v; if (wq.q) { wq.page = 0; clearSel(); load(); } });
  let timer;
  search.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => { wq.q = search.value.trim(); wq.page = 0; clearSel(); load(); }, 300);
  });
  const levelSel = select([['', 'Tüm seviyeler'], ...LEVELS.map((l) => [l, l])], wq.level,
    (v) => { wq.level = v; wq.page = 0; clearSel(); load(); });
  const catSel = select([['', 'Tüm kategoriler'], ['none', 'Kategorisiz'], ...state.cats.map((c) => [c.id, c.name])], wq.cat,
    (v) => { wq.cat = v; wq.page = 0; clearSel(); load(); });

  const filtered = (cols) => {
    let q = sb.from('words').select(cols, { count: 'exact' });
    if (wq.q) q = q.ilike(wq.in, `%${wq.q.replace(/[%_\\]/g, (m) => '\\' + m)}%`);
    if (wq.level) q = q.eq('level', wq.level);
    if (wq.cat === 'none') q = q.is('category_id', null);
    else if (wq.cat) q = q.eq('category_id', wq.cat);
    return q;
  };
  const bulk = bulkSelect({
    table: 'words', noun: 'kelime', list, filtered,
    warn: 'Bu kelimelere ait kullanıcı istatistikleri de silinir.',
    done: () => { wq.page = 0; load(); },
  });
  const clearSel = bulk.clear;

  shell(
    h('div', { class: 'toolbar' }, search, inSel, levelSel, catSel,
      h('button', { class: 'btn small', type: 'button', onclick: () => wordForm() }, '+ Yeni kelime')),
    info, bulk.bar, list, pager,
  );

  async function load() {
    const from = wq.page * PAGE;
    const { data, count, error } = await filtered('id, en, tr, types, level, category_id, synonyms, examples, description').order('en').range(from, from + PAGE - 1);
    if (error) return list.replaceChildren(message('error', trError(error)));

    info.textContent = count ? `${count} kelime` : '';
    list.replaceChildren(...(data.length ? data.map((w) => bulk.row(w.id, w.en,
      h('button', { class: 'wrow', type: 'button', onclick: () => wordForm(w.id) },
        h('div', { class: 'wmain' },
          h('b', {}, w.en), ' ', h('span', { class: 'wtype' }, joinList(w.types)),
          h('div', { class: 'wtr' }, w.tr.join(', ')),
          matchNote(w, wq.q)),
        h('div', { class: 'wmeta' },
          h('span', { class: 'chip' }, w.level),
          w.category_id && h('span', { class: 'chip soft' }, catName(w.category_id))))))
      : [h('p', { class: 'muted' }, wq.q || wq.level || wq.cat ? 'Bu filtrelerle kelime bulunamadı.'
          : 'Henüz kelime yok. "+ Yeni kelime" ile ya da "Excel ile yükle" sekmesinden ekleyebilirsin.')]));
    bulk.setPage(data.map((w) => w.id), count || 0);

    const pages = Math.ceil((count || 0) / PAGE);
    pager.replaceChildren(pages > 1 ? h('div', { class: 'pager-in' },
      h('button', { class: 'btn secondary small', type: 'button', disabled: wq.page === 0, onclick: () => { wq.page--; load(); } }, '‹ Önceki'),
      h('span', { class: 'muted' }, `${wq.page + 1} / ${pages}`),
      h('button', { class: 'btn secondary small', type: 'button', disabled: wq.page >= pages - 1, onclick: () => { wq.page++; load(); } }, 'Sonraki ›'))
      : '');
  }
  load();
}

async function wordForm(id) {
  let w = { en: '', tr: [], description: '', synonyms: [], types: [], examples: [], category_id: null, level: '' };
  if (id) {
    const { data, error } = await sb.from('words').select('*').eq('id', id).single();
    if (error) return toast(trError(error));
    w = data;
  }
  const slot = h('div', { class: 'full' });
  const en = h('input', { value: w.en });
  const tr = h('textarea', { rows: 2 }, joinList(w.tr));
  const desc = h('textarea', { rows: 2 }, w.description || '');
  const syn = h('input', { value: joinList(w.synonyms) });
  const ex = h('textarea', { rows: 3 }, joinList(w.examples));
  const cat = select([['', '— Kategorisiz —'], ...state.cats.map((c) => [c.id, c.name])], w.category_id ?? '');
  const lvl = select([['', 'Seç…'], ...LEVELS.map((l) => [l, l])], w.level);
  const typeBoxes = state.types.map((t) => {
    const cb = h('input', { type: 'checkbox', value: t, checked: w.types.includes(t) });
    return h('label', { class: 'check' }, cb, ' ', t);
  });

  const lbl = (text, input, hint) =>
    h('label', { class: 'field' }, h('span', {}, text), input, hint && h('div', { class: 'hint' }, hint));

  const save = h('button', { class: 'btn', type: 'submit' }, id ? 'Kaydet' : 'Ekle');
  const form = h('form', {
    class: 'card form-grid',
    onsubmit: (e) => {
      e.preventDefault();
      const row = {
        en: en.value.trim(),
        tr: splitList(tr.value),
        description: desc.value.trim() || null,
        synonyms: splitList(syn.value),
        types: typeBoxes.map((l) => l.querySelector('input')).filter((c) => c.checked).map((c) => c.value),
        examples: splitList(ex.value),
        category_id: cat.value ? Number(cat.value) : null,
        level: lvl.value,
      };
      const missing = [!row.en && 'İngilizce', !row.tr.length && 'Türkçe anlam', !row.types.length && 'tür', !row.level && 'seviye'].filter(Boolean);
      if (missing.length) return slot.replaceChildren(message('error', 'Eksik alan: ' + missing.join(', ')));
      busy(save, async () => {
        const { error } = id
          ? await sb.from('words').update(row).eq('id', id)
          : await sb.from('words').insert(row);
        if (error) {
          const dup = /duplicate|unique/i.test(error.message);
          return slot.replaceChildren(message('error', dup ? `"${row.en}" zaten var.` : trError(error)));
        }
        toast(id ? 'Kelime güncellendi.' : 'Kelime eklendi.');
        render();
      });
    },
  },
    slot,
    lbl('İngilizce *', en),
    lbl('Seviye *', lvl),
    lbl('Türkçe anlamlar *', tr, 'Birden fazlaysa ; ile ayır: koşmak; işletmek'),
    lbl('Kategori', cat),
    h('div', { class: 'field full' }, h('span', {}, 'Tür *'), h('div', { class: 'checks' }, typeBoxes)),
    lbl('İngilizce açıklama', desc),
    lbl('Eş anlamlılar', syn, '; ile ayır'),
    h('label', { class: 'field full' }, h('span', {}, 'Örnek cümleler'), ex, h('div', { class: 'hint' }, 'Her cümleyi ; ile ayır')),
    h('div', { class: 'form-actions full' },
      id && h('button', {
        class: 'btn danger small', type: 'button',
        onclick: async () => {
          if (!(await confirmDialog(`"${w.en}" silinsin mi? Bu kelimeye ait kullanıcı istatistikleri de silinir.`))) return;
          const { error } = await sb.from('words').delete().eq('id', id);
          if (error) return toast(trError(error));
          toast('Kelime silindi.'); render();
        },
      }, 'Sil'),
      h('span', { class: 'grow' }),
      h('button', { class: 'btn secondary small', type: 'button', onclick: render }, 'Vazgeç'),
      save),
  );
  shell(h('h2', { class: 'sub' }, id ? `Düzenle: ${w.en}` : 'Yeni kelime'), form);
}

// ================================================================ KATEGORİLER
function categoriesTab() {
  const slot = h('div');
  const name = h('input', { placeholder: 'Yeni kategori adı', class: 'grow' });
  const add = h('button', { class: 'btn small', type: 'submit' }, 'Ekle');
  const dupMsg = (e) => (/duplicate|unique/i.test(e.message) ? 'Bu isimde bir kategori zaten var.' : trError(e));

  const rows = state.cats.map((c) => {
    const input = h('input', { value: c.name, class: 'grow' });
    const saveName = async () => {
      const v = input.value.trim();
      if (!v || v === c.name) return (input.value = c.name);
      const { error } = await sb.from('categories').update({ name: v }).eq('id', c.id);
      if (error) { input.value = c.name; return toast(dupMsg(error)); }
      c.name = v; toast('Kategori adı güncellendi.');
    };
    input.addEventListener('change', saveName);
    input.addEventListener('keydown', (e) => e.key === 'Enter' && input.blur());
    return h('div', { class: 'cat-row' }, input,
      h('button', {
        class: 'btn danger small', type: 'button',
        onclick: async () => {
          if (!(await confirmDialog(`"${c.name}" silinsin mi? Bu kategorideki kelimeler silinmez, kategorisiz kalır.`))) return;
          const { error } = await sb.from('categories').delete().eq('id', c.id);
          if (error) return toast(trError(error));
          await loadLookups(); toast('Kategori silindi.'); render();
        },
      }, 'Sil'));
  });

  shell(
    h('form', {
      class: 'toolbar',
      onsubmit: (e) => {
        e.preventDefault();
        const v = name.value.trim();
        if (!v) return;
        busy(add, async () => {
          const { error } = await sb.from('categories').insert({ name: v });
          if (error) return slot.replaceChildren(message('error', dupMsg(error)));
          await loadLookups(); toast('Kategori eklendi.'); render();
        });
      },
    }, name, add),
    slot,
    h('p', { class: 'muted' }, state.cats.length ? 'Adı değiştirmek için üzerine yazıp Enter\'a bas.' : 'Henüz kategori yok.'),
    h('div', { class: 'cat-list' }, rows),
  );
}

// ================================================================ CÜMLELER
const SPAGE = 30;
const sq = { q: '', page: 0 };
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Parça cümlede ayrı bir kelime olarak geçiyor mu? ("in", "garden" içinde sayılmaz)
const inSentence = (part, sentence) => new RegExp(`(^|[^\\p{L}\\p{N}])${escRe(part)}(?=$|[^\\p{L}\\p{N}])`, 'iu').test(sentence);

// Cümle satırını kontrol eder: { errors: {alan: mesaj}, data }
function checkSentence(v) {
  const errors = {};
  const add = (k, msg) => (errors[k] = errors[k] ? errors[k] + ' ' + msg : msg);
  const sentence = String(v.sentence ?? '').trim();
  if (!sentence) add('sentence', 'Cümle boş.');
  const data = {
    sentence,
    key_words: splitList(v.key_words),
    prepositions: splitList(v.prepositions).map((x) => x.toLowerCase()),
    conjunctions: splitList(v.conjunctions).map((x) => x.toLowerCase()),
  };
  if (sentence) {
    for (const [k, label] of [['key_words', 'kelime'], ['prepositions', 'edat'], ['conjunctions', 'bağlaç']])
      for (const p of data[k]) if (!inSentence(p, sentence)) add(k, `'${p}' cümlede ayrı bir ${label} olarak bulunamadı.`);
    if (!data.key_words.length && !data.prepositions.length && !data.conjunctions.length)
      add('sentence', 'En az bir önemli kelime, edat ya da bağlaç girilmeli.');
  }
  return { errors, data };
}

function sentencesTab() {
  const list = h('div', { class: 'wlist' }, h('p', { class: 'muted' }, 'Yükleniyor…'));
  const info = h('p', { class: 'muted' });
  const pager = h('div', { class: 'pager' });
  const search = h('input', { type: 'search', placeholder: 'Cümlede ara', value: sq.q, class: 'grow' });
  let timer;
  search.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => { sq.q = search.value.trim(); sq.page = 0; bulk.clear(); load(); }, 300);
  });
  const filtered = (cols) => {
    let q = sb.from('sentences').select(cols, { count: 'exact' });
    if (sq.q) q = q.ilike('sentence', `%${sq.q.replace(/[%_\\]/g, (m) => '\\' + m)}%`);
    return q;
  };
  const bulk = bulkSelect({ table: 'sentences', noun: 'cümle', list, filtered, done: () => { sq.page = 0; load(); } });
  shell(
    h('div', { class: 'toolbar' }, search,
      h('button', { class: 'btn small', type: 'button', onclick: () => sentenceForm() }, '+ Yeni cümle')),
    info, bulk.bar, list, pager,
  );

  async function load() {
    const from = sq.page * SPAGE;
    const { data, count, error } = await filtered('*').order('id', { ascending: false }).range(from, from + SPAGE - 1);
    if (error) return list.replaceChildren(message('error', trError(error)));
    info.textContent = count ? `${count} cümle` : '';
    list.replaceChildren(...(data.length ? data.map((s) => bulk.row(s.id, s.sentence,
      h('button', { class: 'wrow', type: 'button', onclick: () => sentenceForm(s) },
        h('div', { class: 'wmain' },
          h('div', {}, s.sentence),
          h('div', { class: 'wmeta left' },
            s.key_words.map((x) => h('span', { class: 'chip' }, x)),
            s.prepositions.map((x) => h('span', { class: 'chip info' }, x)),
            s.conjunctions.map((x) => h('span', { class: 'chip ok' }, x)))))))
      : [h('p', { class: 'muted' }, sq.q ? 'Aramaya uyan cümle yok.' : 'Henüz cümle yok. "+ Yeni cümle" ile ya da "Excel ile yükle" sekmesinden ekleyebilirsin.')]));
    bulk.setPage(data.map((x) => x.id), count || 0);
    const pages = Math.ceil((count || 0) / SPAGE);
    pager.replaceChildren(pages > 1 ? h('div', { class: 'pager-in' },
      h('button', { class: 'btn secondary small', type: 'button', disabled: sq.page === 0, onclick: () => { sq.page--; load(); } }, '‹ Önceki'),
      h('span', { class: 'muted' }, `${sq.page + 1} / ${pages}`),
      h('button', { class: 'btn secondary small', type: 'button', disabled: sq.page >= pages - 1, onclick: () => { sq.page++; load(); } }, 'Sonraki ›'))
      : '');
  }
  load();
}

function sentenceForm(s) {
  const id = s?.id;
  const slot = h('div', { class: 'full' });
  const sentence = h('textarea', { rows: 2 }, s?.sentence || '');
  const kw = h('input', { value: joinList(s?.key_words) });
  const pr = h('input', { value: joinList(s?.prepositions) });
  const cj = h('input', { value: joinList(s?.conjunctions) });
  const lbl = (text, input, hint, full) =>
    h('label', { class: 'field' + (full ? ' full' : '') }, h('span', {}, text), input, hint && h('div', { class: 'hint' }, hint));
  const save = h('button', { class: 'btn', type: 'submit' }, id ? 'Kaydet' : 'Ekle');
  const form = h('form', {
    class: 'card form-grid',
    onsubmit: (e) => {
      e.preventDefault();
      const { errors, data } = checkSentence({ sentence: sentence.value, key_words: kw.value, prepositions: pr.value, conjunctions: cj.value });
      if (Object.keys(errors).length) return slot.replaceChildren(message('error', Object.values(errors).join(' ')));
      busy(save, async () => {
        const { error } = id ? await sb.from('sentences').update(data).eq('id', id) : await sb.from('sentences').insert(data);
        if (error) return slot.replaceChildren(message('error', /duplicate|unique/i.test(error.message) ? 'Bu cümle zaten var.' : trError(error)));
        toast(id ? 'Cümle güncellendi.' : 'Cümle eklendi.');
        render();
      });
    },
  },
    slot,
    lbl('Cümle *', sentence, null, true),
    lbl('Önemli kelimeler', kw, 'Cümlede geçtiği haliyle, ; ile ayır: jumped; garden', true),
    lbl('Edatlar', pr, '; ile ayır: over; in'),
    lbl('Bağlaçlar', cj, '; ile ayır: and; because'),
    h('div', { class: 'form-actions full' },
      id && h('button', {
        class: 'btn danger small', type: 'button',
        onclick: async () => {
          if (!(await confirmDialog('Bu cümle silinsin mi?'))) return;
          const { error } = await sb.from('sentences').delete().eq('id', id);
          if (error) return toast(trError(error));
          toast('Cümle silindi.'); render();
        },
      }, 'Sil'),
      h('span', { class: 'grow' }),
      h('button', { class: 'btn secondary small', type: 'button', onclick: render }, 'Vazgeç'),
      save),
  );
  shell(h('h2', { class: 'sub' }, id ? 'Cümleyi düzenle' : 'Yeni cümle'), form);
}

// ================================================================ HAVUZ (edat / bağlaç / önemli kelime)
async function poolTab() {
  shell(h('p', { class: 'muted' }, 'Yükleniyor…'));
  const { data, error } = await sb.from('function_words').select('kind, word').order('word');
  if (error) return shell(message('error', trError(error)));
  const kinds = [['edat', 'Edatlar'], ['bağlaç', 'Bağlaçlar'], ['kelime', 'Önemli kelimeler']];

  const word = h('input', { placeholder: 'Yeni edat ya da bağlaç', class: 'grow' });
  const kind = select([['edat', 'Edat'], ['bağlaç', 'Bağlaç']], 'edat');
  const add = h('button', { class: 'btn small', type: 'submit' }, 'Ekle');

  shell(
    h('p', { class: 'muted' }, 'Cümle Tamamlama oyununda yanlış şıklar bu havuzdan seçilir. Cümle ekledikçe yeni edat ve bağlaçlar buraya kendiliğinden eklenir. Yazım hatalı olanları silebilirsin.'),
    h('form', {
      class: 'toolbar',
      onsubmit: (e) => {
        e.preventDefault();
        const v = word.value.trim().toLowerCase();
        if (!v) return;
        busy(add, async () => {
          const { error: err } = await sb.from('function_words').insert({ kind: kind.value, word: v });
          if (err) return toast(/duplicate|unique/i.test(err.message) ? 'Bu zaten havuzda var.' : trError(err));
          toast('Havuza eklendi.'); poolTab();
        });
      },
    }, word, kind, add),
    ...kinds.map(([k, label]) => {
      const items = data.filter((x) => x.kind === k);
      return h('div', { class: 'card pool' },
        h('h3', {}, `${label} (${items.length})`),
        items.length ? h('div', { class: 'pool-items' }, items.map((x) =>
          h('span', { class: 'pool-item' }, x.word,
            h('button', {
              type: 'button', class: 'pool-del', title: 'Sil', 'aria-label': `${x.word} sil`,
              onclick: async () => {
                if (!(await confirmDialog(`"${x.word}" havuzdan silinsin mi? Cümlelerdeki kullanımı değişmez.`))) return;
                const { error: err } = await sb.from('function_words').delete().eq('kind', k).eq('word', x.word);
                if (err) return toast(trError(err));
                toast('Silindi.'); poolTab();
              },
            }, '×'))))
          : h('p', { class: 'muted' }, 'Boş.'));
    }),
  );
}

// ================================================================ EXCEL (kelimeler ve cümleler)
const SENT_COLS = [
  { key: 'sentence',     label: 'Cümle',            required: true },
  { key: 'key_words',    label: 'Önemli kelimeler', list: true },
  { key: 'prepositions', label: 'Edatlar',          list: true },
  { key: 'conjunctions', label: 'Bağlaçlar',        list: true },
];
const SENT_ALIASES = {
  sentence: ['cümle', 'cümleler', 'sentence'],
  key_words: ['önemlikelimeler', 'önemlikelime', 'kelimeler', 'anahtarkelimeler'],
  prepositions: ['edatlar', 'edat', 'prepositions', 'preps', 'prep'],
  conjunctions: ['bağlaçlar', 'bağlaç', 'conjunctions'],
};

// İki yükleme türünün farkları burada
const KINDS = {
  kelime: {
    label: 'Kelimeler', table: 'words', keyField: 'en', cols: COLS, aliases: ALIASES,
    shownCols: COLS.filter((c) => c.key !== 'examples' && c.key !== 'description'),
    file: 'kelime', widths: [14, 30, 30, 24, 14, 44, 16, 8],
    sample: () => ['run', 'koşmak; işletmek; yönetmek', 'to move quickly on foot', 'sprint; dash; manage',
      'fiil; isim', 'I run every morning; She runs a small shop', state.cats[0]?.name || 'Spor', 'A1'],
    refSheet: () => {
      const n = Math.max(state.types.length, LEVELS.length, state.cats.length);
      const ref = [['Tür', 'Seviye', 'Kategori']];
      for (let i = 0; i < n; i++) ref.push([state.types[i] || '', LEVELS[i] || '', state.cats[i]?.name || '']);
      return ref;
    },
    help: 'Veritabanında zaten olan kelimeler güncellenir.',
  },
  cumle: {
    label: 'Cümleler', table: 'sentences', keyField: 'sentence', cols: SENT_COLS, aliases: SENT_ALIASES,
    shownCols: SENT_COLS, file: 'cumle', widths: [60, 24, 16, 16],
    sample: () => ['The cat jumped over the box in the garden.', 'jumped; garden', 'over; in', ''],
    refSheet: null,
    help: 'Önemli kelimeleri cümlede geçtiği haliyle yaz. Veritabanında aynısı olan cümleler güncellenir.',
  },
};

let excel = null; // { kind, rows, filter, missingCats, done, fileName }
let excelKind = 'kelime';

function excelTab() {
  const K = KINDS[excelKind];
  const kindChips = h('div', { class: 'filters' }, Object.entries(KINDS).map(([k, c]) =>
    h('button', {
      type: 'button', class: 'filter' + (excelKind === k ? ' active' : ''),
      onclick: () => { if (excelKind !== k) { excelKind = k; excel = null; excelTab(); } },
    }, c.label)));
  const tpl = h('button', { class: 'btn secondary small', type: 'button' }, '⬇️ Şablonu indir');
  tpl.addEventListener('click', () => busy(tpl, downloadTemplate));
  const all = h('button', { class: 'btn secondary small', type: 'button' }, `📥 Tüm ${K.label.toLocaleLowerCase('tr')} (Excel)`);
  all.addEventListener('click', () => busy(all, () => downloadAll(K).catch((e) => toast(trError(e), 4000))));

  const fileInput = h('input', { type: 'file', accept: '.xlsx,.xls,.csv', hidden: true });
  const drop = h('label', { class: 'drop' },
    fileInput,
    h('div', { class: 'drop-ico', 'aria-hidden': 'true' }, '📄'),
    h('b', {}, 'Excel dosyasını buraya sürükle'),
    h('div', { class: 'muted' }, 'ya da seçmek için tıkla (.xlsx, .xls, .csv)'));
  const handle = (file) => file && readFile(file);
  fileInput.addEventListener('change', () => handle(fileInput.files[0]));
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); handle(e.dataTransfer.files[0]); });

  shell(
    kindChips,
    h('div', { class: 'card steps' },
      h('div', {}, h('b', {}, '1. '), 'Şablonu indir ve doldur. Birden fazla değeri ', h('code', {}, ';'), ' ile ayır.'),
      h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' }, tpl, all),
      h('div', { class: 'muted small' }, `"Tüm ${K.label.toLocaleLowerCase('tr')}" veritabanındakilerin hepsini aynı şablon düzeninde indirir; düzenleyip geri yükleyebilirsin.`),
      h('div', { class: 'mt' }, h('b', {}, '2. '), 'Doldurduğun dosyayı yükle. Önce önizleme gösterilir, onaylamadan hiçbir şey kaydedilmez. ' + K.help)),
    drop,
    h('div', { id: 'preview' }),
  );
  if (excel) renderPreview();
}

async function downloadTemplate() {
  const K = KINDS[excelKind];
  const X = await loadXlsx();
  const wb = X.utils.book_new();
  const head = K.cols.map((c) => c.label + (c.required ? ' *' : ''));
  const ws = X.utils.aoa_to_sheet([head, K.sample()]);
  ws['!cols'] = K.widths.map((wch) => ({ wch }));
  X.utils.book_append_sheet(wb, ws, K.label);
  if (K.refSheet) {
    const ws2 = X.utils.aoa_to_sheet(K.refSheet());
    ws2['!cols'] = [{ wch: 12 }, { wch: 8 }, { wch: 24 }];
    X.utils.book_append_sheet(wb, ws2, 'Geçerli değerler');
  }
  X.writeFile(wb, `${K.file}-sablonu.xlsx`);
}

// Veritabanındaki tüm kelimeleri / cümleleri yükleme şablonuyla aynı sütunlarda indir
async function downloadAll(K) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from(K.table).select('*').order('id').range(from, from + 999);
    if (error) throw error;
    rows.push(...data);
    if (data.length < 1000) break;
  }
  const cell = (r, c) => {
    if (c.key === 'category') return catName(r.category_id);
    const v = r[c.key];
    return Array.isArray(v) ? v.join('; ') : (v ?? '');
  };
  const X = await loadXlsx();
  const wb = X.utils.book_new();
  const head = K.cols.map((c) => c.label + (c.required ? ' *' : ''));
  const ws = X.utils.aoa_to_sheet([head, ...rows.map((r) => K.cols.map((c) => cell(r, c)))]);
  ws['!cols'] = K.widths.map((wch) => ({ wch }));
  ws['!autofilter'] = { ref: X.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length, c: K.cols.length - 1 } }) };
  X.utils.book_append_sheet(wb, ws, K.label);
  const d = new Date();
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  X.writeFile(wb, `mme-${K.file}-${stamp}.xlsx`);
  toast(`${rows.length} ${K.label.toLocaleLowerCase('tr')} indirildi.`);
}

async function readFile(file) {
  const K = KINDS[excelKind];
  const preview = document.getElementById('preview');
  preview.replaceChildren(h('p', { class: 'muted' }, 'Dosya okunuyor…'));
  try {
    const X = await loadXlsx();
    const wb = X.read(await file.arrayBuffer());
    const ws = wb.Sheets[wb.SheetNames[0]];
    const aoa = X.utils.sheet_to_json(ws, { header: 1, defval: '', raw: false, blankrows: true });
    if (!aoa.length) throw new Error('Dosya boş.');

    // Başlıkları eşleştir
    const header = aoa[0].map((x) => norm(x));
    const idx = {};
    for (const c of K.cols) {
      const i = header.findIndex((hd) => K.aliases[c.key].includes(hd));
      if (i >= 0) idx[c.key] = i;
    }
    const missing = K.cols.filter((c) => c.required && idx[c.key] == null).map((c) => c.label);
    if (missing.length) throw new Error(`Excel'de şu sütunlar bulunamadı: ${missing.join(', ')}. Şablondaki başlıkları kullan.`);

    const rows = [];
    for (let r = 1; r < aoa.length; r++) {
      const line = aoa[r];
      if (!line || line.every((v) => String(v).trim() === '')) continue;
      const get = (k) => (idx[k] == null ? '' : String(line[idx[k]] ?? '').trim());
      rows.push({ rowNo: r + 1, raw: Object.fromEntries(K.cols.map((c) => [c.key, get(c.key)])) });
    }
    if (!rows.length) throw new Error('Başlık satırının altında veri bulunamadı.');

    excel = { kind: excelKind, rows, filter: 'tum', fileName: file.name, done: null };
    await validateRows();
    renderPreview();
  } catch (err) {
    excel = null;
    preview.replaceChildren(message('error', err.message || String(err)));
  }
}

async function fetchExisting(K) {
  const map = new Map();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from(K.table).select(`id, ${K.keyField}`).order('id').range(from, from + 999);
    if (error) throw error;
    data.forEach((w) => map.set(lower(w[K.keyField]), w.id));
    if (data.length < 1000) break;
  }
  return map;
}

function checkWordRow(v, ctx) {
  const errors = {};
  const add = (k, msg) => (errors[k] = errors[k] ? errors[k] + ' ' + msg : msg);
  const en = v.en.trim();
  if (!en) add('en', 'İngilizce kelime boş.');
  const tr = splitList(v.tr);
  if (!tr.length) add('tr', 'Türkçe anlam boş.');
  const types = splitList(v.types).map(lower);
  if (!types.length) add('types', 'Tür boş.');
  for (const t of types) if (!ctx.typeSet.has(t)) add('types', `'${t}' geçerli bir tür değil (${state.types.join(', ')}).`);
  const level = v.level.toUpperCase();
  if (!level) add('level', 'Seviye boş.');
  else if (!LEVELS.includes(level)) add('level', `Seviye '${v.level}' geçersiz (${LEVELS.join(', ')} olmalı).`);
  let category_id = null;
  if (v.category) {
    category_id = ctx.catByName.get(lower(v.category)) ?? null;
    if (category_id == null) {
      add('category', `'${v.category}' kategorisi tanımlı değil.`);
      ctx.missingCats.set(lower(v.category), v.category);
    }
  }
  return {
    errors,
    data: { en, tr, types, level, category_id, description: v.description || null,
      synonyms: splitList(v.synonyms), examples: splitList(v.examples) },
  };
}

async function validateRows() {
  const K = KINDS[excel.kind];
  const existing = await fetchExisting(K);
  const ctx = {
    catByName: new Map(state.cats.map((c) => [lower(c.name), c.id])),
    typeSet: new Set(state.types),
    missingCats: new Map(),
  };
  const seen = new Map();
  for (const row of excel.rows) {
    const { errors, data } = excel.kind === 'kelime' ? checkWordRow(row.raw, ctx) : checkSentence(row.raw);
    const keyVal = data[K.keyField];
    if (keyVal) {
      const k = lower(keyVal);
      if (seen.has(k)) {
        const msg = `Bu ${excel.kind === 'kelime' ? 'kelime' : 'cümle'} dosyada ${seen.get(k)}. satırda da var.`;
        errors[K.keyField] = errors[K.keyField] ? errors[K.keyField] + ' ' + msg : msg;
      } else seen.set(k, row.rowNo);
    }
    row.errors = errors;
    row.data = data;
    row.existingId = keyVal ? existing.get(lower(keyVal)) ?? null : null;
    row.status = Object.keys(errors).length ? 'hata' : row.existingId ? 'guncelle' : 'yeni';
  }
  excel.missingCats = [...ctx.missingCats.values()];
}

const STATUS = {
  yeni: ['Yeni', 'ok'], guncelle: ['Güncellenecek', 'info'], hata: ['Hatalı', 'bad'],
  eklendi: ['Eklendi', 'ok'], guncellendi: ['Güncellendi', 'ok'],
};

function renderPreview() {
  const preview = document.getElementById('preview');
  if (!preview || !excel) return;
  const K = KINDS[excel.kind];
  const count = (s) => excel.rows.filter((r) => r.status === s).length;
  const ok = excel.rows.filter((r) => r.status === 'yeni' || r.status === 'guncelle');
  const bad = excel.rows.filter((r) => r.status === 'hata');

  const filters = [['tum', 'Tümü', excel.rows.length], ['yeni', 'Yeni', count('yeni')],
    ['guncelle', 'Güncellenecek', count('guncelle')], ['hata', 'Hatalı', bad.length]];
  if (excel.done) filters.splice(1, 2, ['eklendi', 'Eklendi', count('eklendi')], ['guncellendi', 'Güncellendi', count('guncellendi')]);

  const shown = excel.rows.filter((r) => excel.filter === 'tum' || r.status === excel.filter);
  const LIMIT = 300;

  const upload = h('button', { class: 'btn small', type: 'button', disabled: !ok.length }, `${ok.length} satırı yükle`);
  upload.addEventListener('click', () => busy(upload, () => uploadRows(ok)));
  const addCats = excel.missingCats?.length && !excel.done ? h('button', { class: 'btn secondary small', type: 'button' },
    `Eksik ${excel.missingCats.length} kategoriyi ekle`) : null;
  addCats?.addEventListener('click', () => busy(addCats, async () => {
    const { error } = await sb.from('categories').insert(excel.missingCats.map((name) => ({ name })));
    if (error) return toast(trError(error));
    await loadLookups(); await validateRows();
    toast('Kategoriler eklendi, dosya yeniden kontrol edildi.');
    renderPreview();
  }));
  const report = !bad.length ? null : h('button', { class: 'btn secondary small', type: 'button', onclick: () => downloadErrors(bad) },
    '⬇️ Hata raporunu indir');

  const table = h('div', { class: 'table-wrap' }, h('table', { class: 'ptable' },
    h('thead', {}, h('tr', {}, h('th', {}, 'Satır'), h('th', {}, 'Durum'),
      ...K.shownCols.map((c) => h('th', {}, c.label)), h('th', {}, 'Hata'))),
    h('tbody', {}, shown.slice(0, LIMIT).map((r) => {
      const [label, cls] = STATUS[r.status];
      return h('tr', { class: r.status === 'hata' ? 'row-bad' : '' },
        h('td', {}, r.rowNo),
        h('td', {}, h('span', { class: `chip ${cls}` }, label)),
        ...K.shownCols.map((c) => h('td', { class: r.errors?.[c.key] ? 'err' : '' }, r.raw[c.key])),
        h('td', { class: 'errtext' }, Object.values(r.errors || {}).join(' ')));
    }))));

  preview.replaceChildren(...[
    h('h2', { class: 'sub' }, excel.done ? 'Yükleme sonucu' : 'Önizleme', h('span', { class: 'muted' }, ' · ' + excel.fileName)),
    excel.done && message(excel.done.failed ? 'error' : 'ok', excel.done.text),
    h('div', { class: 'filters' }, filters.map(([id, label, n]) =>
      h('button', {
        type: 'button', class: 'filter' + (excel.filter === id ? ' active' : ''),
        onclick: () => { excel.filter = id; renderPreview(); },
      }, `${label} (${n})`))),
    h('div', { class: 'toolbar' }, !excel.done && upload, addCats, report,
      h('span', { class: 'grow' }),
      h('button', { class: 'btn ghost small', type: 'button', onclick: () => { excel = null; excelTab(); } }, 'Temizle')),
    table,
    shown.length > LIMIT && h('p', { class: 'muted' }, `İlk ${LIMIT} satır gösteriliyor (toplam ${shown.length}).`),
  ].filter(Boolean));
}

async function uploadRows(rows) {
  const K = KINDS[excel.kind];
  const noun = excel.kind === 'kelime' ? 'kelime' : 'cümle';
  const preview = document.getElementById('preview');
  const progress = h('p', { class: 'muted' });
  preview.prepend(progress);
  let inserted = 0, updated = 0, failed = 0;
  const setProgress = () => (progress.textContent = `Yükleniyor… ${inserted + updated + failed} / ${rows.length}`);

  const markFail = (r, err) => {
    failed++;
    r.status = 'hata';
    r.errors = { [K.keyField]: /duplicate|unique/i.test(err.message) ? `Bu ${noun} zaten var.` : err.message };
  };

  // Yeniler: 200'lük gruplar, grup hata verirse tek tek dene
  const news = rows.filter((r) => r.status === 'yeni');
  for (let i = 0; i < news.length; i += 200) {
    const chunk = news.slice(i, i + 200);
    const { error } = await sb.from(K.table).insert(chunk.map((r) => r.data));
    if (!error) { chunk.forEach((r) => (r.status = 'eklendi')); inserted += chunk.length; }
    else {
      for (const r of chunk) {
        const { error: e } = await sb.from(K.table).insert(r.data);
        if (e) markFail(r, e); else { r.status = 'eklendi'; inserted++; }
        setProgress();
      }
    }
    setProgress();
  }

  // Güncellenecekler: aynı anda 6 istek
  const ups = rows.filter((r) => r.status === 'guncelle');
  for (let i = 0; i < ups.length; i += 6) {
    await Promise.all(ups.slice(i, i + 6).map(async (r) => {
      const { error } = await sb.from(K.table).update(r.data).eq('id', r.existingId);
      if (error) markFail(r, error); else { r.status = 'guncellendi'; updated++; }
    }));
    setProgress();
  }

  excel.done = {
    failed,
    text: `${inserted} ${noun} eklendi, ${updated} ${noun} güncellendi` + (failed ? `, ${failed} satır yüklenemedi.` : '.'),
  };
  excel.filter = 'tum';
  renderPreview();
  toast(excel.done.text);
}

async function downloadErrors(rows) {
  const K = KINDS[excel.kind];
  const X = await loadXlsx();
  const aoa = [['Satır', ...K.cols.map((c) => c.label), 'Hata'],
    ...rows.map((r) => [r.rowNo, ...K.cols.map((c) => r.raw[c.key]), Object.values(r.errors || {}).join(' ')])];
  const ws = X.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [6, ...K.widths, 60].map((wch) => ({ wch }));
  const wb = X.utils.book_new();
  X.utils.book_append_sheet(wb, ws, 'Hatalar');
  X.writeFile(wb, `${K.file}-hata-raporu.xlsx`);
}

// ================================================================ GERİ BİLDİRİMLER
async function countPending() {
  const { count } = await sb.from('feedback').select('id', { count: 'exact', head: true }).eq('status', 'bekliyor');
  const changed = (state.pending || 0) !== (count || 0);
  state.pending = count || 0;
  if (changed) render();
}

const fb = { filter: 'bekliyor' };
async function feedbackTab() {
  const list = h('div', {}, h('p', { class: 'muted' }, 'Yükleniyor…'));
  shell(
    h('div', { class: 'filters' }, [['bekliyor', 'Bekleyenler'], ['tum', 'Tümü']].map(([id, label]) =>
      h('button', { type: 'button', class: 'filter' + (fb.filter === id ? ' active' : ''), onclick: () => { fb.filter = id; feedbackTab(); } }, label))),
    list,
  );
  let q = sb.from('feedback').select('*').order('created_at', { ascending: fb.filter === 'bekliyor' }).limit(100);
  if (fb.filter === 'bekliyor') q = q.eq('status', 'bekliyor');
  const { data, error } = await q;
  if (error) return list.replaceChildren(message('error', trError(error)));
  if (!data.length) return list.replaceChildren(h('p', { class: 'muted' }, fb.filter === 'bekliyor' ? 'Bekleyen geri bildirim yok. 🎉' : 'Henüz geri bildirim yok.'));
  const ids = [...new Set(data.filter((f) => f.word_id).map((f) => f.word_id))];
  const words = new Map();
  if (ids.length) {
    const { data: ws } = await sb.from('words').select('*').in('id', ids);
    (ws || []).forEach((w) => words.set(w.id, w));
  }
  list.replaceChildren(...data.map((f) => feedbackCard(f, words.get(f.word_id))));
}

function feedbackCard(f, word) {
  const done = f.status !== 'bekliyor';
  const who = f.is_guest ? 'Misafir' : f.sender_email || 'Bilinmiyor';
  const reply = h('textarea', { rows: 2, placeholder: f.kind === 'genel' ? 'Cevabın (kullanıcının "Geri bildirimlerim" bölümünde görünür)' : 'Kullanıcıya not (zorunlu değil)' });
  const slot = h('div');
  const after = async (text) => { toast(text); await countPending(); feedbackTab(); };
  const act = (btn, action, final) => busy(btn, async () => {
    if (action === 'cevapla' && !reply.value.trim()) return slot.replaceChildren(message('error', 'Cevap boş olamaz.'));
    const { error } = await sb.rpc('review_feedback', { p_id: f.id, p_action: action, p_final: final ?? null, p_reply: reply.value.trim() || null });
    if (error) return slot.replaceChildren(message('error', trError(error)));
    after({ onayla: 'Onaylandı, kelime güncellendi.', reddet: 'Reddedildi.', cevapla: 'Cevap gönderildi.' }[action]);
  });
  const del = h('button', {
    class: 'btn danger small', type: 'button',
    onclick: async () => {
      if (!(await confirmDialog('Bu geri bildirim silinsin mi?'))) return;
      const { error } = await sb.from('feedback').delete().eq('id', f.id);
      if (error) return toast(trError(error));
      after('Silindi.');
    },
  }, 'Sil');

  const head = h('div', { class: 'fb-item-head' },
    h('b', {}, f.kind === 'kelime' ? `Kelime önerisi: ${word?.en || f.proposed?.en || ''}` : 'Yorum'),
    statusChip(f.status), h('span', { class: 'muted small' }, `${who} · ${fmtDate(f.created_at)}`));

  if (f.kind === 'genel') {
    return h('div', { class: 'card fb-admin' }, head, h('p', { class: 'fb-msg' }, f.message),
      f.admin_reply && h('div', { class: 'fb-reply' }, h('b', {}, 'Cevabın: '), f.admin_reply),
      !done && reply, slot,
      h('div', { class: 'form-actions' }, del, h('span', { class: 'grow' }),
        !done && h('button', { class: 'btn small', type: 'button', onclick: (e) => act(e.currentTarget, 'cevapla') }, 'Cevapla')));
  }

  // Kelime önerisi: şu anki ve önerilen bilgiler yan yana, değişenler renkli
  const p = f.proposed || {};
  const base = done ? null : word;
  const diff = h('div', { class: 'table-wrap' }, h('table', { class: 'ptable fb-diff' },
    h('thead', {}, h('tr', {}, h('th', {}, 'Alan'), h('th', {}, done ? 'Önerilen' : 'Şu anki'), !done && h('th', {}, 'Önerilen'))),
    h('tbody', {}, FIELDS.map(([k, label]) => {
      const changed = base && !sameValue(k, base[k], p[k]);
      return h('tr', { class: changed ? 'changed' : '' }, h('td', {}, label),
        h('td', {}, showValue(k, done ? p[k] : base?.[k], state.cats)),
        !done && h('td', {}, showValue(k, p[k], state.cats)));
    }))));
  if (!word && !done) return h('div', { class: 'card fb-admin' }, head, message('error', 'Bu kelime silinmiş.'), h('div', { class: 'form-actions' }, del));
  const form = !done && wordFields({ ...word, ...p }, { cats: state.cats, types: state.types });
  const edit = h('details', { class: 'fb-edit' }, h('summary', {}, 'Önerilen hali düzenle'), form?.node);
  return h('div', { class: 'card fb-admin' }, head, f.message && h('p', { class: 'fb-msg' }, f.message), diff,
    f.admin_reply && h('div', { class: 'fb-reply' }, h('b', {}, 'Notun: '), f.admin_reply),
    !done && edit, !done && reply, slot,
    h('div', { class: 'form-actions' }, del, h('span', { class: 'grow' }),
      !done && h('button', { class: 'btn secondary small', type: 'button', onclick: (e) => act(e.currentTarget, 'reddet') }, 'Reddet'),
      !done && h('button', {
        class: 'btn small', type: 'button',
        onclick: (e) => {
          const { data, error } = form.read();
          if (error) return slot.replaceChildren(message('error', error));
          act(e.currentTarget, 'onayla', data);
        },
      }, 'Onayla')));
}

// ================================================================ YÖNETİCİLER
const errText = (e) => {
  const m = e?.message || '';
  if (/USER_NOT_FOUND/.test(m)) return 'Bu e-postayla kayıtlı kullanıcı bulunamadı.';
  if (/LAST_ADMIN/.test(m)) return 'Son adminin yetkisi kaldırılamaz. Önce başka birini admin yap.';
  if (/USER_DISABLED/.test(m)) return 'Bu kullanıcı pasif. Önce "Kullanıcılar" sekmesinden aktif et.';
  if (/IS_ADMIN/.test(m)) return 'Adminler pasif yapılamaz. Önce "Yöneticiler" sekmesinden admin yetkisini kaldır.';
  if (/SELF/.test(m)) return 'Kendini pasif yapamazsın.';
  return trError(e);
};
// ---------------------------------------------------------------- PDF denemeler
// Türe göre hazır ayarlar (ÖSYM soru sırası değişebilir; admin hepsini düzenleyebilir)
const EXAM_PRESETS = {
  yds: { label: 'YDS', q_count: 80, n_opts: 5, duration_m: 180, scoring: { per_correct: 1.25, wrong_per_correct: 0 },
    sections: [['Kelime', 1, 6], ['Dilbilgisi', 7, 16], ['Cloze Test', 17, 26], ['Cümle Tamamlama', 27, 36], ['Çeviri', 37, 42],
      ['Paragraf', 43, 62], ['Diyalog Tamamlama', 63, 67], ['Yakın Anlamlı Cümle', 68, 71], ['Paragraf Tamamlama', 72, 75], ['Anlamı Bozan Cümle', 76, 80]] },
  yokdil: { label: 'YÖKDİL', q_count: 80, n_opts: 5, duration_m: 180, scoring: { per_correct: 1.25, wrong_per_correct: 0 },
    sections: [['Boşluk Doldurma (kelime + dilbilgisi)', 1, 20], ['Cloze Test', 21, 30], ['Cümle Tamamlama', 31, 41], ['Çeviri İng → Tr', 42, 47],
      ['Çeviri Tr → İng', 48, 53], ['Paragraf Tamamlama', 54, 59], ['Anlamı Bozan Cümle', 60, 65], ['Paragraf', 66, 80]] },
  kelime: { label: 'Kelime denemesi (puansız)', q_count: 40, n_opts: 5, duration_m: 40, scoring: null, sections: [['Kelime', 1, 40]] },
  ozel: { label: 'Özel', q_count: 40, n_opts: 5, duration_m: 60, scoring: { per_correct: 2.5, wrong_per_correct: 0 }, sections: [['Bölüm 1', 1, 40]] },
};
const examErr = (e) => {
  const m = e?.message || '';
  if (m.includes('BAD_KEY_LEN')) return 'Cevap anahtarındaki harf sayısı soru sayısıyla aynı olmalı.';
  if (m.includes('BAD_KEY_CHARS')) return 'Cevap anahtarında şık sayısının dışında bir harf var.';
  if (m.includes('BAD_COUNT')) return 'Soru sayısı 1 ile 200 arasında olmalı.';
  return trError(e);
};

async function examsTab() {
  const list = h('div', { class: 'card' }, h('p', { class: 'muted' }, 'Yükleniyor…'));
  shell(
    h('p', { class: 'muted' }, 'Denemeyi PDF olarak yükle, türünü seç, cevap anahtarını ve bölümleri gir. Kullanıcılar sadece aktif denemeleri görür. Cevap anahtarı kullanıcılara deneme bitene kadar gönderilmez.'),
    h('div', { class: 'toolbar' }, h('button', { class: 'btn small', type: 'button', onclick: () => examForm(null) }, '+ Yeni deneme')),
    list,
  );
  const { data, error } = await sb.rpc('admin_exams');
  if (error) return list.replaceChildren(message('error', trError(error)));
  if (!data.length) return list.replaceChildren(h('p', { class: 'muted' }, 'Henüz deneme yok.'));
  list.replaceChildren(...data.map((x) => h('div', { class: 'admin-row' },
    h('div', { class: 'grow' },
      h('b', {}, x.title), ' ', h('span', { class: 'chip soft' }, EXAM_PRESETS[x.kind]?.label.split(' ')[0] || x.kind),
      h('span', { class: 'chip ' + (x.active ? 'ok' : 'soft') }, x.active ? 'Aktif' : 'Pasif'),
      h('div', { class: 'muted small' }, `${x.q_count} soru · ${x.n_opts} şık · ${x.duration_m ? x.duration_m + ' dk' : 'süre yok'} · ${(x.sections || []).length} bölüm · ${x.attempts} çözüm`
        + (x.pdf_path ? '' : ' · ⚠️ PDF yok'))),
    h('button', { class: 'btn ghost small', type: 'button', onclick: async () => {
      const { error: err } = await sb.rpc('admin_exam_active', { p_id: x.id, p_active: !x.active });
      if (err) return toast(trError(err));
      toast(x.active ? 'Pasif yapıldı.' : 'Aktif yapıldı; kullanıcılar artık görebilir.'); examsTab();
    } }, x.active ? 'Pasif yap' : 'Aktif yap'),
    h('button', { class: 'btn ghost small', type: 'button', onclick: () => examForm(x) }, 'Düzenle'),
    h('button', { class: 'btn ghost small', type: 'button', onclick: async () => {
      if (!(await confirmDialog(`"${x.title}" silinsin mi? Kullanıcıların bu denemedeki çözüm istatistikleri de silinir.`, 'Sil'))) return;
      const { data: path, error: err } = await sb.rpc('admin_exam_delete', { p_id: x.id });
      if (err) return toast(trError(err));
      if (path) await sb.storage.from('exams').remove([path]);
      toast('Deneme silindi.'); examsTab();
    } }, 'Sil'))));
}

function examForm(x) {
  const isNew = !x;
  const v = x ? { ...x, sections: (x.sections || []).map((s) => [s.name, s.from, s.to]) }
    : { title: '', kind: 'yds', active: false, key: '', ...structuredClone(EXAM_PRESETS.yds) };
  const fieldRow = (label, input, hint) => h('label', { class: 'field' }, h('span', {}, label), input, hint ? h('div', { class: 'hint' }, hint) : null);
  const title = h('input', { type: 'text', maxlength: 120, value: v.title, placeholder: 'Ör. YDS Deneme 1', required: true });
  const kind = h('select', {}, Object.entries(EXAM_PRESETS).map(([k, p]) => h('option', { value: k, selected: k === v.kind }, p.label)));
  const active = h('input', { type: 'checkbox', checked: v.active });
  const file = h('input', { type: 'file', accept: 'application/pdf' });
  const qn = h('input', { type: 'number', min: 1, max: 200, value: v.q_count });
  const opts = h('select', {}, [4, 5].map((o) => h('option', { value: o, selected: o === v.n_opts }, o + ' şık')));
  const mins = h('input', { type: 'number', min: 0, max: 600, value: v.duration_m || '', placeholder: 'Süre yok' });
  const scored = h('input', { type: 'checkbox', checked: !!v.scoring });
  const per = h('input', { type: 'number', step: '0.01', min: 0, value: v.scoring?.per_correct ?? 1.25 });
  const pen = h('input', { type: 'number', min: 0, max: 10, value: v.scoring?.wrong_per_correct ?? 0 });
  const key = h('textarea', { rows: 3, placeholder: 'Ör. ABCDE DCBAE … (boşluk ve satır sonu yok sayılır)', spellcheck: 'false', class: 'ex-key-input' });
  key.value = v.key || '';
  const keyInfo = h('div', { class: 'hint' });
  const secBox = h('div', { class: 'ex-sec-edit' });
  let secs = v.sections.map((s) => [...s]);

  const scoreRows = h('div', { class: 'ex-score-rows' }, fieldRow('Doğru başına puan', per), fieldRow('Kaç yanlış 1 doğruyu götürür', pen, '0 = yanlışlar doğruyu götürmez'));
  const drawScore = () => { scoreRows.style.display = scored.checked ? '' : 'none'; };
  scored.addEventListener('change', drawScore);
  const cleanKey = () => key.value.toUpperCase().replace(/[^A-Z]/g, '');
  const drawKey = () => {
    const k = cleanKey(), n = Number(qn.value) || 0, bad = [...k].filter((c) => c.charCodeAt(0) - 64 > Number(opts.value)).length;
    keyInfo.textContent = `${k.length} / ${n} cevap` + (bad ? ` · ⚠️ ${bad} geçersiz harf` : '') + (k.length === n && !bad ? ' ✓' : '');
    keyInfo.className = 'hint' + (k.length === n && !bad ? ' ok-text' : ' bad-text');
  };
  key.addEventListener('input', drawKey); qn.addEventListener('input', drawKey); opts.addEventListener('change', drawKey);
  const drawSecs = () => {
    secBox.replaceChildren(
      ...secs.map((s, i) => h('div', { class: 'ex-sec-line' },
        h('input', { type: 'text', value: s[0], 'aria-label': 'Bölüm adı', oninput: (e) => { s[0] = e.target.value; } }),
        h('input', { type: 'number', min: 1, value: s[1], 'aria-label': 'İlk soru', oninput: (e) => { s[1] = Number(e.target.value); } }),
        h('span', {}, '–'),
        h('input', { type: 'number', min: 1, value: s[2], 'aria-label': 'Son soru', oninput: (e) => { s[2] = Number(e.target.value); } }),
        h('button', { class: 'btn ghost small', type: 'button', 'aria-label': 'Bölümü sil', onclick: () => { secs.splice(i, 1); drawSecs(); } }, '✕'))),
      h('button', { class: 'btn ghost small', type: 'button', onclick: () => {
        const last = secs[secs.length - 1]; const from = last ? last[2] + 1 : 1;
        secs.push(['Yeni bölüm', from, Math.max(from, Number(qn.value) || from)]); drawSecs();
      } }, '+ Bölüm ekle'));
  };
  kind.addEventListener('change', () => {
    const p = EXAM_PRESETS[kind.value];
    qn.value = p.q_count; opts.value = p.n_opts; mins.value = p.duration_m || '';
    scored.checked = !!p.scoring; per.value = p.scoring?.per_correct ?? 1; pen.value = p.scoring?.wrong_per_correct ?? 0;
    secs = p.sections.map((s) => [...s]); drawSecs(); drawScore(); drawKey();
  });
  drawSecs(); drawScore(); drawKey();

  const save = h('button', { class: 'btn', type: 'submit' }, isNew ? 'Kaydet' : 'Değişiklikleri kaydet');
  const form = h('form', { class: 'card ex-admin-form', onsubmit: (e) => {
    e.preventDefault();
    const n = Number(qn.value);
    const bad = secs.find((s) => !s[0].trim() || s[1] < 1 || s[2] > n || s[1] > s[2]);
    if (bad) return toast(`Bölüm aralıkları 1–${n} arasında olmalı ("${bad[0] || 'adsız'}").`, 5000);
    if (isNew && !file.files[0]) return toast('Deneme PDF dosyasını seç.');
    busy(save, async () => {
      let pdf_path = '';
      const f = file.files[0];
      if (f) {
        if (f.size > 50 * 1024 * 1024) return toast('PDF en fazla 50 MB olabilir.');
        pdf_path = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.pdf`;
        const { error: upErr } = await sb.storage.from('exams').upload(pdf_path, f, { contentType: 'application/pdf' });
        if (upErr) return toast('PDF yüklenemedi: ' + trError(upErr), 6000);
      }
      const payload = { title: title.value, kind: kind.value, active: active.checked, pdf_path, q_count: n, n_opts: Number(opts.value),
        duration_m: Number(mins.value) > 0 ? Number(mins.value) : '', scoring: scored.checked ? { per_correct: Number(per.value), wrong_per_correct: Number(pen.value) } : null,
        sections: secs.map(([name, from, to]) => ({ name: name.trim(), from, to })), key: key.value };
      const { error } = await sb.rpc('admin_exam_save', { p_id: x?.id ?? null, p: payload });
      if (error) {
        if (pdf_path) await sb.storage.from('exams').remove([pdf_path]);
        return toast(examErr(error), 6000);
      }
      if (pdf_path && x?.pdf_path) await sb.storage.from('exams').remove([x.pdf_path]);
      toast(isNew ? 'Deneme eklendi.' : 'Deneme güncellendi.');
      examsTab();
    });
  } },
    h('h3', { style: 'margin:0 0 12px' }, isNew ? 'Yeni deneme' : 'Denemeyi düzenle'),
    fieldRow('Başlık', title),
    h('div', { class: 'ex-admin-grid' },
      fieldRow('Tür', kind, 'Türü seçince soru sayısı, süre, puanlama ve bölümler hazır gelir; hepsini değiştirebilirsin.'),
      h('label', { class: 'field check' }, active, h('span', {}, 'Aktif (kullanıcılar görebilir)'))),
    fieldRow(isNew ? 'Deneme PDF\'i' : 'Deneme PDF\'i (değiştirmek için yeni dosya seç)', file, x?.pdf_path ? 'Şu an yüklü bir PDF var.' : 'En fazla 50 MB.'),
    h('div', { class: 'ex-admin-grid three' }, fieldRow('Soru sayısı', qn), fieldRow('Şık sayısı', opts), fieldRow('Süre (dakika)', mins, 'Geri sayım için. Boş = süre yok')),
    h('label', { class: 'field check' }, scored, h('span', {}, 'Puan hesaplansın (kapalıysa sadece doğru / yanlış / boş)')),
    scoreRows,
    fieldRow('Cevap anahtarı', key), keyInfo,
    h('div', { class: 'field' }, h('span', {}, 'Bölümler (soru aralıkları)'), secBox),
    h('div', { class: 'modal-actions' }, h('button', { class: 'btn ghost small', type: 'button', onclick: () => examsTab() }, 'Vazgeç'), save));
  shell(form);
  title.focus();
}

// ---------------------------------------------------------------- herkese açık meydan okumalar
async function challengesTab() {
  const list = h('div', { class: 'card' }, h('p', { class: 'muted' }, 'Yükleniyor…'));
  const pad = (n) => String(n).padStart(2, '0');
  const local = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const now = new Date(); now.setSeconds(0, 0);
  // Varsayılan: bu pazartesi 00:00 – gelecek pazartesi 00:00
  const mon = new Date(now); mon.setHours(0, 0, 0, 0); mon.setDate(mon.getDate() - ((mon.getDay() + 6) % 7));
  const nextMon = new Date(mon); nextMon.setDate(mon.getDate() + 7);
  const title = h('input', { type: 'text', maxlength: 60, value: 'Haftalık meydan okuma', 'aria-label': 'Başlık' });
  const target = h('input', { type: 'number', min: 10, max: 100000, value: 500, 'aria-label': 'Hedef puan' });
  const bonus = h('input', { type: 'number', min: 0, max: 1000, value: 50, 'aria-label': 'Bonus puan' });
  const starts = h('input', { type: 'datetime-local', value: local(mon), 'aria-label': 'Başlangıç' });
  const ends = h('input', { type: 'datetime-local', value: local(nextMon), 'aria-label': 'Bitiş' });
  const add = h('button', { class: 'btn small', type: 'submit' }, 'Herkese aç');
  const fieldRow = (label, input) => h('label', { class: 'field' }, h('span', {}, label), input);
  shell(
    h('p', { class: 'muted' }, 'Herkese açık meydan okumalar tüm üyelerin ana sayfasında görünür. Katılanlar süre bitene kadar sadece kendi puanını görür; bitince sonuçlar açılır. Hedefe ulaşan bonus puan alır.'),
    h('form', {
      class: 'card ch-admin-form', onsubmit: (e) => {
        e.preventDefault();
        busy(add, async () => {
          const { error } = await sb.rpc('admin_challenge_create', {
            p_title: title.value, p_target: Number(target.value), p_bonus: Number(bonus.value),
            p_starts: new Date(starts.value).toISOString(), p_ends: new Date(ends.value).toISOString(),
          });
          if (error) {
            const m = error.message || '';
            return toast(m.includes('BAD_DATES') ? 'Bitiş, başlangıçtan ve şu andan sonra olmalı.' : m.includes('BAD_TARGET') ? 'Hedef 10 ile 100.000 arasında olmalı.' : trError(error), 5000);
          }
          toast('Meydan okuma herkese açıldı.');
          challengesTab();
        });
      },
    },
      h('h3', { style: 'margin:0 0 10px' }, 'Yeni meydan okuma'),
      fieldRow('Başlık', title),
      h('div', { class: 'ch-admin-grid' }, fieldRow('Hedef puan', target), fieldRow('Bonus puan', bonus),
        fieldRow('Başlangıç', starts), fieldRow('Bitiş', ends)),
      add),
    list,
  );
  const { data, error } = await sb.rpc('admin_challenges');
  if (error) return list.replaceChildren(message('error', trError(error)));
  if (!data.length) return list.replaceChildren(h('p', { class: 'muted' }, 'Henüz herkese açık meydan okuma yok.'));
  const when = (t) => new Date(t).toLocaleString('tr', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  list.replaceChildren(...data.map((c) => {
    const st = new Date(c.ends_at) <= new Date() ? 'Bitti' : new Date(c.starts_at) > new Date() ? 'Başlamadı' : 'Devam ediyor';
    return h('div', { class: 'admin-row' },
      h('div', { class: 'grow' },
        h('b', {}, c.title), h('span', { class: 'chip soft' }, st),
        h('div', { class: 'muted small' }, `${when(c.starts_at)} – ${when(c.ends_at)} · hedef ${c.target} ⭐ · bonus +${c.bonus} · ${c.members} katılımcı`
          + (c.reached != null ? ` · ${c.reached} kişi hedefe ulaştı` : '') + ` · kod ${c.code}`)),
      h('button', {
        class: 'btn ghost small', type: 'button',
        onclick: async () => {
          if (!(await confirmDialog(`"${c.title}" silinsin mi? Katılımcıların listesinden de kalkar (kazanılmış bonuslar kalır).`, 'Sil'))) return;
          const { error: err } = await sb.rpc('admin_challenge_delete', { p_id: c.id });
          if (err) return toast(trError(err));
          toast('Silindi.');
          challengesTab();
        },
      }, 'Sil'));
  }));
}

async function adminsTab() {
  const me = await getProfile();
  const list = h('div', { class: 'card' }, h('p', { class: 'muted' }, 'Yükleniyor…'));
  const email = h('input', { type: 'email', placeholder: 'kullanici@ornek.com', class: 'grow', 'aria-label': 'Admin yapılacak kişinin e-postası' });
  const add = h('button', { class: 'btn small', type: 'submit' }, 'Admin yap');
  shell(
    h('p', { class: 'muted' }, 'Adminler kelimeleri, kategorileri, cümleleri ve geri bildirimleri yönetebilir. Adminler de dahil kimse kullanıcıların istatistiklerini göremez.'),
    h('form', {
      class: 'toolbar', onsubmit: (e) => {
        e.preventDefault();
        const v = email.value.trim();
        if (!v) return;
        busy(add, async () => {
          const { error } = await sb.rpc('set_admin', { p_email: v, p_admin: true });
          if (error) return toast(errText(error), 5000);
          toast(`${v} artık admin.`);
          adminsTab();
        });
      },
    }, email, add),
    list,
  );
  const { data, error } = await sb.rpc('list_admins');
  if (error) return list.replaceChildren(message('error', trError(error)));
  list.replaceChildren(...data.map((a) => h('div', { class: 'admin-row' },
    h('span', { class: 'grow' }, a.email || '(e-postasız hesap)', a.id === me.id ? h('span', { class: 'chip soft' }, 'sen') : null),
    h('button', {
      class: 'btn ghost small', type: 'button',
      onclick: async () => {
        const self = a.id === me.id;
        if (!(await confirmDialog(self ? 'Kendi admin yetkini kaldırmak istiyor musun? Admin paneline bir daha giremezsin.'
          : `${a.email} kişisinin admin yetkisi kaldırılsın mı?`, 'Evet, kaldır'))) return;
        const { error: err } = await sb.rpc('set_admin', { p_email: a.email, p_admin: false });
        if (err) return toast(errText(err), 5000);
        toast('Yetki kaldırıldı.');
        if (self) return location.reload();
        adminsTab();
      },
    }, 'Yetkiyi kaldır'))));
}

// ================================================================ KULLANICILAR
const uq = { q: '', page: 0 };
const UPAGE = 30;
const ago = (t) => {
  if (!t) return 'hiç';
  const d = Math.floor((Date.now() - new Date(t)) / 864e5);
  return d <= 0 ? 'bugün' : d === 1 ? 'dün' : d < 30 ? `${d} gün önce` : new Date(t).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' });
};

async function usersTab() {
  const summary = h('div', { class: 'stat-grid users-stats' }, h('p', { class: 'muted' }, 'Yükleniyor…'));
  const list = h('div', { class: 'card' }, h('p', { class: 'muted' }, 'Yükleniyor…'));
  const info = h('p', { class: 'muted' });
  const pager = h('div', { class: 'pager' });
  const search = h('input', { type: 'search', placeholder: 'E-posta ile ara', value: uq.q, class: 'grow', 'aria-label': 'Kullanıcı ara' });
  let timer;
  search.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => { uq.q = search.value.trim(); uq.page = 0; load(); }, 300);
  });
  shell(
    summary,
    h('h2', { class: 'sub' }, 'Üyeler'),
    h('p', { class: 'muted' }, 'Pasif yapılan kullanıcı bu e-postayla bir daha giriş yapamaz, açık oturumu kapatılır. Verileri silinmez; istersen tekrar aktif edebilirsin.'),
    h('div', { class: 'toolbar' }, search),
    info, list, pager,
  );

  const stat = (val, label, sub) => h('div', { class: 'stat' },
    h('div', { class: 'stat-val' }, String(val ?? 0)), h('div', { class: 'stat-label' }, label), sub && h('div', { class: 'stat-sub' }, sub));
  sb.rpc('admin_user_summary').then(({ data, error }) => {
    if (error) return summary.replaceChildren(message('error', trError(error)));
    const s = data?.[0] || {};
    summary.replaceChildren(
      stat(s.members, 'Üye', `son 7 gün: +${s.new_7d} · 30 gün: +${s.new_30d}`),
      stat(s.active_today, 'Bugün oynayan üye'),
      stat(s.active_7d, 'Son 7 gün oynayan', `30 gün: ${s.active_30d}`),
      stat(s.guest_active_7d, 'Misafir (son 7 gün)', `toplam misafir: ${s.guests}`),
      stat(s.admins, 'Admin'),
      stat(s.disabled, 'Pasif'));
  });

  const act = (btn, fn, args, ok) => busy(btn, async () => {
    const { error } = await sb.rpc(fn, args);
    if (error) return toast(errText(error), 5000);
    toast(ok); usersTab();
  });

  async function load() {
    const { data, error } = await sb.rpc('admin_list_users', { p_q: uq.q, p_offset: uq.page * UPAGE, p_limit: UPAGE });
    if (error) return list.replaceChildren(message('error', trError(error)));
    const total = data[0]?.total || 0;
    info.textContent = total ? `${total} üye` + (uq.q ? ' bulundu' : '') : '';
    const me = await getProfile();
    list.replaceChildren(...(data.length ? data.map((u) => h('div', { class: 'user-row' },
      h('div', { class: 'grow' },
        h('div', { class: 'user-mail' }, u.email || '(e-postasız hesap)',
          u.id === me.id && h('span', { class: 'chip soft' }, 'sen'),
          u.is_admin && h('span', { class: 'chip info' }, 'Admin'),
          u.disabled_at && h('span', { class: 'chip bad' }, 'Pasif')),
        h('div', { class: 'muted small' },
          `Kayıt: ${ago(u.created_at)} · Son giriş: ${ago(u.last_sign_in_at)} · Son oyun: ${ago(u.last_played_at)}`)),
      h('div', { class: 'user-actions' },
        u.disabled_at
          ? h('button', { class: 'btn ghost small', type: 'button',
              onclick: (e) => act(e.currentTarget, 'set_user_disabled', { p_email: u.email, p_disabled: false }, `${u.email} tekrar aktif.`) }, 'Aktif et')
          : !u.is_admin && u.id !== me.id && [
              h('button', { class: 'btn ghost small', type: 'button',
                onclick: async (e) => {
                  const b = e.currentTarget;
                  if (await confirmDialog(`${u.email} admin yapılsın mı? Kelimeleri, cümleleri ve kullanıcıları yönetebilecek.`, 'Evet, admin yap'))
                    act(b, 'set_admin', { p_email: u.email, p_admin: true }, `${u.email} artık admin.`);
                } }, 'Admin yap'),
              h('button', { class: 'btn ghost small danger-text', type: 'button',
                onclick: async (e) => {
                  const b = e.currentTarget;
                  if (await confirmDialog(`${u.email} pasif yapılsın mı? Bu e-postayla bir daha giriş yapamaz.`, 'Evet, pasif yap'))
                    act(b, 'set_user_disabled', { p_email: u.email, p_disabled: true }, `${u.email} pasif yapıldı.`);
                } }, 'Pasif yap')])))
      : [h('p', { class: 'muted' }, uq.q ? 'Aramaya uyan üye yok.' : 'Henüz üye yok.')]));
    const pages = Math.ceil(total / UPAGE);
    pager.replaceChildren(pages > 1 ? h('div', { class: 'pager-in' },
      h('button', { class: 'btn secondary small', type: 'button', disabled: uq.page === 0, onclick: () => { uq.page--; load(); } }, '‹ Önceki'),
      h('span', { class: 'muted' }, `${uq.page + 1} / ${pages}`),
      h('button', { class: 'btn secondary small', type: 'button', disabled: uq.page >= pages - 1, onclick: () => { uq.page++; load(); } }, 'Sonraki ›'))
      : '');
  }
  load();
}

// ---------------------------------------------------------------- veritabanı kullanımı
// Supabase ücretsiz plan sınırları (plan değişirse buradan güncelle)
const DB_LIMIT = 500 * 1024 * 1024;
const FILE_LIMIT = 1024 * 1024 * 1024;
const DB_GROUPS = [
  ['İçerik (kelimeler, cümleler)', '#5b5bd6', { words: 'Kelimeler', categories: 'Kategoriler', word_types: 'Kelime türleri', sentences: 'Cümleler', function_words: 'Edat / bağlaç havuzu' }],
  ['Kullanıcı ilerlemesi', '#1f9d68', { answer_log: 'Cevap geçmişi', user_word_stats: 'Kelime istatistikleri', game_sessions: 'Oyun oturumları', saved_games: 'Yarım kalan oyunlar' }],
  ['Puanlar ve meydan okumalar', '#e8a317', { points_log: 'Puan geçmişi', daily_activity: 'Günlük aktivite', challenges: 'Meydan okumalar', challenge_members: 'Meydan okuma katılımcıları' }],
  ['Birlikte Oyna (odalar)', '#d9480f', { rooms: 'Odalar', room_players: 'Oda oyuncuları', room_questions: 'Oda soruları', room_answers: 'Oda cevapları', room_keys: 'Oda cevap anahtarları' }],
  ['Denemeler', '#0b7285', { exams: 'Denemeler', exam_keys: 'Deneme cevap anahtarları', exam_attempts: 'Deneme çözümleri' }],
  ['Kullanıcılar ve geri bildirim', '#9c36b5', { profiles: 'Kullanıcı profilleri', guest_plays: 'Misafir oyun hakları', guest_windows: 'Misafir süre pencereleri', feedback: 'Geri bildirimler' }],
];
const SCHEMA_LABEL = { auth: 'Giriş ve oturumlar (Supabase Auth)', storage: 'Dosya kayıtları (Supabase Storage)', realtime: 'Canlı bağlantı (Realtime)' };
const fmtBytes = (b) => {
  b = Number(b) || 0;
  if (b < 1024) return b + ' B';
  if (b < 1024 * 1024) return (b / 1024).toLocaleString('tr', { maximumFractionDigits: 0 }) + ' KB';
  if (b < 1024 ** 3) return (b / 1024 / 1024).toLocaleString('tr', { maximumFractionDigits: 1 }) + ' MB';
  return (b / 1024 ** 3).toLocaleString('tr', { maximumFractionDigits: 2 }) + ' GB';
};
const pctOf = (a, b) => (b ? (a / b) * 100 : 0);
const pctStr = (p) => '%' + (p < 1 && p > 0 ? p.toLocaleString('tr', { maximumFractionDigits: 1 }) : Math.round(p));

async function dbUsageTab() {
  const box = h('div', {}, h('div', { class: 'card' }, h('p', { class: 'muted' }, 'Hesaplanıyor…')));
  shell(
    h('p', { class: 'muted' }, 'Veritabanında ve dosya depolamada ne kadar yer kullanıldığını, ne kadar kaldığını ve hangi verilerin ne kadar yer kapladığını gösterir.'),
    h('div', { class: 'toolbar' }, h('button', { class: 'btn small ghost', type: 'button', onclick: () => dbUsageTab() }, '↻ Yenile')),
    box,
  );
  const { data, error } = await sb.rpc('admin_db_usage');
  if (error) return box.replaceChildren(message('error', trError(error)));

  const groups = DB_GROUPS.map(([label, color, names]) => ({ label, color, items: [], bytes: 0, names }));
  const other = { label: 'Diğer tablolar', color: '#868e96', items: [], bytes: 0 };
  const system = new Map();
  for (const t of data.tables) {
    let g;
    if (t.schema === 'public') g = groups.find((x) => t.name in x.names) || other;
    else {
      const k = SCHEMA_LABEL[t.schema] ? t.schema : 'diğer';
      if (!system.has(k)) system.set(k, { label: SCHEMA_LABEL[k] || 'Diğer Supabase sistem verileri', color: '#adb5bd', items: [], bytes: 0, sys: true });
      g = system.get(k);
    }
    g.items.push({ ...t, label: g.names?.[t.name] || (t.schema === 'public' ? t.name : t.schema + '.' + t.name) });
    g.bytes += t.bytes;
  }
  const tableSum = data.tables.reduce((a, t) => a + t.bytes, 0);
  const internal = { label: 'PostgreSQL iç yapısı (katalog, sistem)', color: '#ced4da', items: [], bytes: Math.max(0, data.db_bytes - tableSum), sys: true };
  const all = [...groups, other, ...system.values(), internal].filter((g) => g.bytes > 0).sort((a, b) => b.bytes - a.bytes);
  all.forEach((g) => g.items.sort((a, b) => b.bytes - a.bytes));

  const used = data.db_bytes, left = Math.max(0, DB_LIMIT - used), usedP = pctOf(used, DB_LIMIT);
  const fileUsed = data.files.reduce((a, f) => a + Number(f.bytes), 0), fileP = pctOf(fileUsed, FILE_LIMIT);
  const level = (p) => (p >= 90 ? 'bad' : p >= 70 ? 'warn' : 'ok');
  const meter = (p, segs) => h('div', { class: 'dbu-meter', role: 'img', 'aria-label': `${pctStr(p)} kullanıldı` },
    segs ? segs.map((g) => h('i', { style: `width:${pctOf(g.bytes, DB_LIMIT)}%; background:${g.color}`, title: `${g.label}: ${fmtBytes(g.bytes)}` }))
      : h('i', { class: 'lvl-' + level(p), style: `width:${Math.min(100, p)}%` }));

  box.replaceChildren(...[
    h('div', { class: 'dbu-top' },
      h('div', { class: 'card dbu-card' },
        h('div', { class: 'muted small' }, '🗄️ Veritabanı'),
        h('div', { class: 'dbu-big' }, fmtBytes(used), h('span', {}, ` / ${fmtBytes(DB_LIMIT)}`)),
        meter(usedP, all),
        h('div', { class: 'dbu-line' }, h('span', { class: 'lvl-text-' + level(usedP) }, `${pctStr(usedP)} kullanıldı`), h('span', {}, `${fmtBytes(left)} boş`))),
      h('div', { class: 'card dbu-card' },
        h('div', { class: 'muted small' }, '📁 Dosya depolama (deneme PDF\'leri)'),
        h('div', { class: 'dbu-big' }, fmtBytes(fileUsed), h('span', {}, ` / ${fmtBytes(FILE_LIMIT)}`)),
        meter(fileP),
        h('div', { class: 'dbu-line' }, h('span', { class: 'lvl-text-' + level(fileP) }, `${pctStr(fileP)} kullanıldı`), h('span', {}, `${fmtBytes(Math.max(0, FILE_LIMIT - fileUsed))} boş`)),
        h('div', { class: 'muted small' }, data.files.length ? data.files.map((f) => `${f.bucket === 'exams' ? 'Denemeler' : f.bucket}: ${f.count} dosya, ${fmtBytes(f.bytes)}`).join(' · ') : 'Henüz dosya yok.'))),
    usedP >= 70 ? message(usedP >= 90 ? 'error' : 'info', usedP >= 90
      ? 'Veritabanı neredeyse dolu. Dolunca site yalnızca okunabilir moda geçebilir; eski verileri temizlemen ya da planı yükseltmen gerekir.'
      : 'Veritabanının büyük kısmı dolu. Aşağıdan en çok yer kaplayan verilere göz atabilirsin.') : null,
    h('div', { class: 'card' },
      h('h3', { style: 'margin:0 0 4px' }, 'Hangi veri ne kadar yer kaplıyor?'),
      h('p', { class: 'muted small', style: 'margin:0 0 8px' }, 'Bir gruba dokununca içindeki tablolar ve kayıt sayıları açılır. Boyutlara dizinler (indeks) de dahildir.'),
      all.map((g) => h('details', { class: 'dbu-group' },
        h('summary', {},
          h('span', { class: 'dbu-dot', style: `background:${g.color}` }),
          h('span', { class: 'grow' }, g.label, g.sys ? h('span', { class: 'muted small' }, ' · sistem') : null),
          h('b', {}, fmtBytes(g.bytes)), h('span', { class: 'muted small dbu-p' }, pctStr(pctOf(g.bytes, used)))),
        g.items.length ? h('div', { class: 'dbu-items' }, g.items.map((t) => h('div', { class: 'dbu-item' },
          h('span', { class: 'grow' }, t.label), h('span', { class: 'muted small' }, `${Number(t.rows).toLocaleString('tr')} kayıt`), h('span', {}, fmtBytes(t.bytes)))))
          : h('p', { class: 'muted small' }, 'PostgreSQL\'in kendi kataloğu ve sistem dosyaları; silinemez.')))),
    h('p', { class: 'muted small' }, `Sınırlar Supabase ücretsiz planına göre (veritabanı 500 MB, dosya 1 GB). Son ölçüm: ${new Date(data.at).toLocaleString('tr')}. Sistem tablolarındaki kayıt sayıları tahminidir.`),
  ].filter(Boolean));
}

