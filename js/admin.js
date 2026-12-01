// Admin paneli: kelimeler, kategoriler, Excel ile toplu yükleme
import { sb, getProfile, trError } from './sb.js';
import { h, mount, brand, toast, busy, message } from './ui.js';
import { go } from './app.js';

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
  render();
}

function render() {
  ({ kelimeler: wordsTab, kategoriler: categoriesTab, excel: excelTab })[state.tab]();
}

function shell(...content) {
  const tabs = [['kelimeler', 'Kelimeler'], ['kategoriler', 'Kategoriler'], ['excel', 'Excel ile yükle']];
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

// ================================================================ KELİMELER
const PAGE = 30;
const wq = { q: '', level: '', cat: '', page: 0 };

function wordsTab() {
  const list = h('div', { class: 'wlist' }, h('p', { class: 'muted' }, 'Yükleniyor…'));
  const info = h('p', { class: 'muted' });
  const pager = h('div', { class: 'pager' });

  const search = h('input', { type: 'search', placeholder: 'İngilizce kelime ara', value: wq.q, class: 'grow' });
  let timer;
  search.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => { wq.q = search.value.trim(); wq.page = 0; load(); }, 300);
  });
  const levelSel = select([['', 'Tüm seviyeler'], ...LEVELS.map((l) => [l, l])], wq.level,
    (v) => { wq.level = v; wq.page = 0; load(); });
  const catSel = select([['', 'Tüm kategoriler'], ['none', 'Kategorisiz'], ...state.cats.map((c) => [c.id, c.name])], wq.cat,
    (v) => { wq.cat = v; wq.page = 0; load(); });

  shell(
    h('div', { class: 'toolbar' }, search, levelSel, catSel,
      h('button', { class: 'btn small', type: 'button', onclick: () => wordForm() }, '+ Yeni kelime')),
    info, list, pager,
  );

  async function load() {
    const from = wq.page * PAGE;
    let q = sb.from('words').select('id, en, tr, types, level, category_id', { count: 'exact' })
      .order('en').range(from, from + PAGE - 1);
    if (wq.q) q = q.ilike('en', `%${wq.q.replace(/[%_\\]/g, (m) => '\\' + m)}%`);
    if (wq.level) q = q.eq('level', wq.level);
    if (wq.cat === 'none') q = q.is('category_id', null);
    else if (wq.cat) q = q.eq('category_id', wq.cat);
    const { data, count, error } = await q;
    if (error) return list.replaceChildren(message('error', trError(error)));

    info.textContent = count ? `${count} kelime` : '';
    list.replaceChildren(...(data.length ? data.map((w) =>
      h('button', { class: 'wrow', type: 'button', onclick: () => wordForm(w.id) },
        h('div', { class: 'wmain' },
          h('b', {}, w.en), ' ', h('span', { class: 'wtype' }, joinList(w.types)),
          h('div', { class: 'wtr' }, w.tr.join(', '))),
        h('div', { class: 'wmeta' },
          h('span', { class: 'chip' }, w.level),
          w.category_id && h('span', { class: 'chip soft' }, catName(w.category_id)))))
      : [h('p', { class: 'muted' }, wq.q || wq.level || wq.cat ? 'Bu filtrelerle kelime bulunamadı.'
          : 'Henüz kelime yok. "+ Yeni kelime" ile ya da "Excel ile yükle" sekmesinden ekleyebilirsin.')]));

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

// ================================================================ EXCEL
let excel = null; // { rows, filter, missingCats, done }

function excelTab() {
  const tpl = h('button', { class: 'btn secondary small', type: 'button' }, '⬇️ Şablonu indir');
  tpl.addEventListener('click', () => busy(tpl, downloadTemplate));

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
    h('div', { class: 'card steps' },
      h('div', {}, h('b', {}, '1. '), 'Şablonu indir ve doldur. Birden fazla değeri ', h('code', {}, ';'), ' ile ayır.'),
      tpl,
      h('div', { class: 'mt' }, h('b', {}, '2. '), 'Doldurduğun dosyayı yükle. Önce önizleme gösterilir, onaylamadan hiçbir şey kaydedilmez. Veritabanında zaten olan kelimeler güncellenir.')),
    drop,
    h('div', { id: 'preview' }),
  );
  if (excel) renderPreview();
}

async function downloadTemplate() {
  const X = await loadXlsx();
  const wb = X.utils.book_new();
  const head = COLS.map((c) => c.label + (c.required ? ' *' : ''));
  const sample = ['run', 'koşmak; işletmek; yönetmek', 'to move quickly on foot', 'sprint; dash; manage',
    'fiil; isim', 'I run every morning; She runs a small shop', state.cats[0]?.name || 'Spor', 'A1'];
  const ws = X.utils.aoa_to_sheet([head, sample]);
  ws['!cols'] = [14, 30, 30, 24, 14, 44, 16, 8].map((wch) => ({ wch }));
  X.utils.book_append_sheet(wb, ws, 'Kelimeler');
  const n = Math.max(state.types.length, LEVELS.length, state.cats.length);
  const ref = [['Tür', 'Seviye', 'Kategori']];
  for (let i = 0; i < n; i++) ref.push([state.types[i] || '', LEVELS[i] || '', state.cats[i]?.name || '']);
  const ws2 = X.utils.aoa_to_sheet(ref);
  ws2['!cols'] = [{ wch: 12 }, { wch: 8 }, { wch: 24 }];
  X.utils.book_append_sheet(wb, ws2, 'Geçerli değerler');
  X.writeFile(wb, 'kelime-sablonu.xlsx');
}

async function readFile(file) {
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
    for (const c of COLS) {
      const i = header.findIndex((hd) => ALIASES[c.key].includes(hd));
      if (i >= 0) idx[c.key] = i;
    }
    const missing = COLS.filter((c) => c.required && idx[c.key] == null).map((c) => c.label);
    if (missing.length) throw new Error(`Excel'de şu sütunlar bulunamadı: ${missing.join(', ')}. Şablondaki başlıkları kullan.`);

    const rows = [];
    for (let r = 1; r < aoa.length; r++) {
      const line = aoa[r];
      if (!line || line.every((v) => String(v).trim() === '')) continue;
      const get = (k) => (idx[k] == null ? '' : String(line[idx[k]] ?? '').trim());
      rows.push({ rowNo: r + 1, raw: Object.fromEntries(COLS.map((c) => [c.key, get(c.key)])) });
    }
    if (!rows.length) throw new Error('Başlık satırının altında kelime bulunamadı.');

    excel = { rows, filter: 'tum', fileName: file.name, done: null };
    await validateRows();
    renderPreview();
  } catch (err) {
    excel = null;
    preview.replaceChildren(message('error', err.message || String(err)));
  }
}

async function fetchExistingWords() {
  const map = new Map();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from('words').select('id, en').order('id').range(from, from + 999);
    if (error) throw error;
    data.forEach((w) => map.set(lower(w.en), w.id));
    if (data.length < 1000) break;
  }
  return map;
}

async function validateRows() {
  const existing = await fetchExistingWords();
  const catByName = new Map(state.cats.map((c) => [lower(c.name), c.id]));
  const typeSet = new Set(state.types);
  const seen = new Map();
  const missingCats = new Map();

  for (const row of excel.rows) {
    const v = row.raw;
    const errors = {};
    const add = (k, msg) => (errors[k] = errors[k] ? errors[k] + ' ' + msg : msg);

    const en = v.en.trim();
    if (!en) add('en', 'İngilizce kelime boş.');
    const tr = splitList(v.tr);
    if (!tr.length) add('tr', 'Türkçe anlam boş.');
    const types = splitList(v.types).map(lower);
    if (!types.length) add('types', 'Tür boş.');
    for (const t of types) if (!typeSet.has(t)) add('types', `'${t}' geçerli bir tür değil (${state.types.join(', ')}).`);
    const level = v.level.toUpperCase();
    if (!level) add('level', 'Seviye boş.');
    else if (!LEVELS.includes(level)) add('level', `Seviye '${v.level}' geçersiz (${LEVELS.join(', ')} olmalı).`);
    let category_id = null;
    if (v.category) {
      category_id = catByName.get(lower(v.category)) ?? null;
      if (category_id == null) {
        add('category', `'${v.category}' kategorisi tanımlı değil.`);
        missingCats.set(lower(v.category), v.category);
      }
    }
    if (en) {
      const key = lower(en);
      if (seen.has(key)) add('en', `Bu kelime dosyada ${seen.get(key)}. satırda da var.`);
      else seen.set(key, row.rowNo);
    }

    row.errors = errors;
    row.existingId = en ? existing.get(lower(en)) ?? null : null;
    row.status = Object.keys(errors).length ? 'hata' : row.existingId ? 'guncelle' : 'yeni';
    row.data = {
      en, tr, types, level, category_id,
      description: v.description || null,
      synonyms: splitList(v.synonyms),
      examples: splitList(v.examples),
    };
  }
  excel.missingCats = [...missingCats.values()];
}

const STATUS = {
  yeni: ['Yeni', 'ok'], guncelle: ['Güncellenecek', 'info'], hata: ['Hatalı', 'bad'],
  eklendi: ['Eklendi', 'ok'], guncellendi: ['Güncellendi', 'ok'],
};

function renderPreview() {
  const preview = document.getElementById('preview');
  if (!preview || !excel) return;
  const count = (s) => excel.rows.filter((r) => r.status === s).length;
  const ok = excel.rows.filter((r) => r.status === 'yeni' || r.status === 'guncelle');
  const bad = excel.rows.filter((r) => r.status === 'hata');

  const filters = [['tum', 'Tümü', excel.rows.length], ['yeni', 'Yeni', count('yeni')],
    ['guncelle', 'Güncellenecek', count('guncelle')], ['hata', 'Hatalı', bad.length]];
  if (excel.done) filters.splice(1, 2, ['eklendi', 'Eklendi', count('eklendi')], ['guncellendi', 'Güncellendi', count('guncellendi')]);

  const shown = excel.rows.filter((r) => excel.filter === 'tum' || r.status === excel.filter);
  const LIMIT = 300;

  const upload = h('button', { class: 'btn small', type: 'button', disabled: !ok.length },
    `${ok.length} satırı yükle`);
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

  const cellCls = (row, key) => (row.errors?.[key] ? 'err' : '');
  const table = h('div', { class: 'table-wrap' }, h('table', { class: 'ptable' },
    h('thead', {}, h('tr', {}, h('th', {}, 'Satır'), h('th', {}, 'Durum'),
      ...COLS.filter((c) => c.key !== 'examples' && c.key !== 'description').map((c) => h('th', {}, c.label)),
      h('th', {}, 'Hata'))),
    h('tbody', {}, shown.slice(0, LIMIT).map((r) => {
      const [label, cls] = STATUS[r.status];
      return h('tr', { class: r.status === 'hata' ? 'row-bad' : '' },
        h('td', {}, r.rowNo),
        h('td', {}, h('span', { class: `chip ${cls}` }, label)),
        ...COLS.filter((c) => c.key !== 'examples' && c.key !== 'description')
          .map((c) => h('td', { class: cellCls(r, c.key) }, r.raw[c.key])),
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
  const preview = document.getElementById('preview');
  const progress = h('p', { class: 'muted' });
  preview.prepend(progress);
  let inserted = 0, updated = 0, failed = 0;
  const setProgress = () => (progress.textContent = `Yükleniyor… ${inserted + updated + failed} / ${rows.length}`);

  const markFail = (r, err) => {
    failed++;
    r.status = 'hata';
    r.errors = { en: /duplicate|unique/i.test(err.message) ? 'Bu kelime zaten var.' : err.message };
  };

  // Yeni kelimeler: 200'lük gruplar, grup hata verirse tek tek dene
  const news = rows.filter((r) => r.status === 'yeni');
  for (let i = 0; i < news.length; i += 200) {
    const chunk = news.slice(i, i + 200);
    const { error } = await sb.from('words').insert(chunk.map((r) => r.data));
    if (!error) { chunk.forEach((r) => (r.status = 'eklendi')); inserted += chunk.length; }
    else {
      for (const r of chunk) {
        const { error: e } = await sb.from('words').insert(r.data);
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
      const { error } = await sb.from('words').update(r.data).eq('id', r.existingId);
      if (error) markFail(r, error); else { r.status = 'guncellendi'; updated++; }
    }));
    setProgress();
  }

  excel.done = {
    failed,
    text: `${inserted} kelime eklendi, ${updated} kelime güncellendi` + (failed ? `, ${failed} satır yüklenemedi.` : '.'),
  };
  excel.filter = 'tum';
  renderPreview();
  toast(excel.done.text);
}

async function downloadErrors(rows) {
  const X = await loadXlsx();
  const aoa = [['Satır', ...COLS.map((c) => c.label), 'Hata'],
    ...rows.map((r) => [r.rowNo, ...COLS.map((c) => r.raw[c.key]), Object.values(r.errors || {}).join(' ')])];
  const ws = X.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [6, 14, 30, 30, 24, 14, 44, 16, 8, 60].map((wch) => ({ wch }));
  const wb = X.utils.book_new();
  X.utils.book_append_sheet(wb, ws, 'Hatalar');
  X.writeFile(wb, 'kelime-hata-raporu.xlsx');
}
