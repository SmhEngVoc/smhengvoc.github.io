// Oyunların ortak altyapısı: kelime havuzu, soru/şık üretimi, ayar ekranı, soru ekranı, sonuç ekranı
import { sb, trError } from './sb.js';
import { gamePointsBox } from './points.js';
import { h, mount, toast, busy, message, planMark } from './ui.js';
import { go } from './app.js';
import { setFeedbackContext, gameNow, deletedWords } from './feedback.js';
import { pushPrev, resetPrev } from './prevq.js';
import { speak, speakBtn, stopSpeaking, speechSettings, saveSpeech } from './speech.js';
import { saveGame, deleteSave, getSave, byIds, ago } from './saves.js';
import { loadLists, neverSet, oftenSet, playableLists, LIST_ICON, PICK_KEY } from './lists.js';
export { deleteSave, byIds };

export const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

// Test türleri: soruda ne görünür, cevap ne olur, hangi kelimeler uygundur
export const TYPES = {
  en_tr:   { label: 'İngilizce → Türkçe', ok: (w) => w.tr.length > 0 },
  tr_en:   { label: 'Türkçe → İngilizce', ok: (w) => w.tr.length > 0 },
  en_desc: { label: 'Kelime → Açıklama',  ok: (w) => !!w.description },
  desc_en: { label: 'Açıklama → Kelime',  ok: (w) => !!w.description },
  syn:     { label: 'Eş anlamlı',          ok: (w) => w.synonyms.length > 0 },
};

// ---------------------------------------------------------------- yardımcılar
export const shuffle = (a) => {
  const r = [...a];
  for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; }
  return r;
};
const pick = (a) => a[Math.floor(Math.random() * a.length)];
export const key = (s) => String(s ?? '').trim().toLocaleLowerCase('tr');
const keySet = (arr) => new Set((arr || []).map(key));

export function fmtTime(ms) {
  const s = Math.round(ms / 1000);
  const m = Math.floor(s / 60);
  return m ? `${m} dk ${s % 60} sn` : `${s} sn`;
}

// Geri sayım için 2:05 biçimi
export function clock(ms) {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// İki kelime birbirinin cevabı sayılabilir mi? (ortak anlam ya da eş anlamlılık)
export function conflicts(a, b) {
  if (a.id === b.id || key(a.en) === key(b.en)) return true;
  const at = keySet(a.tr);
  if (b.tr.some((t) => at.has(key(t)))) return true;
  if (keySet(a.synonyms).has(key(b.en)) || keySet(b.synonyms).has(key(a.en))) return true;
  return false;
}

// ---------------------------------------------------------------- veri
export async function fetchAll(build) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build().range(from, from + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}

// ---------------------------------------------------------------- yarım kalan oyunlar
// O anki ekranın adresi (ör. "hizli-test"); kayıttan dönerken buraya gidilir
export const currentRoute = () => (location.hash.match(/^#\/([\w-]+)/) || [])[1] || 'menu';

/** Oyunun o anki durumunu kaydeder. summary: listede görünecek kısa bilgi */
export function autosave(me, game, summary, state) {
  saveGame(me, { game: game.id, route: currentRoute(), title: game.title, summary, state });
}

/** Kayıtlı oyunu ve oyun verisini yükler. Kayıt yoksa fallback() çağrılır ve null döner. */
export async function loadResume(me, gameId, fallback, loader = loadGameData) {
  mount(h('div', { class: 'splash' }, h('div', { class: 'logo-mark' }, 'M')));
  const sv = await getSave(me, gameId);
  if (!sv?.state) { toast('Kayıtlı oyun bulunamadı.'); fallback(); return null; }
  try { return { st: sv.state, data: await loader(me) }; }
  catch (e) { mount(gameTop(sv.title), message('error', trError(e))); return null; }
}

// Ayar ekranında: bu oyunun yarım kalanı varsa devam et / sil
export function resumeBanner(me, gameId) {
  const box = h('div');
  getSave(me, gameId).then((sv) => {
    if (!sv) return;
    box.replaceChildren(h('div', { class: 'resume-banner' },
      h('div', { class: 'grow' }, h('b', {}, '⏸ Yarım kalan oyunun var'),
        h('div', { class: 'muted small' }, [sv.summary, ago(sv.updated_at)].filter(Boolean).join(' · '))),
      h('button', { class: 'btn small', type: 'button', onclick: () => go(sv.route, { resume: true }) }, 'Devam et'),
      h('button', { class: 'btn ghost small', type: 'button', 'aria-label': 'Yarım kalan oyunu sil', onclick: async () => {
        await deleteSave(me, gameId); box.replaceChildren(); toast('Yarım kalan oyun silindi.');
      } }, '🗑')));
  });
  return box;
}

// Tüm kelimeler + kullanıcının daha önce sorulan kelimeleri (eski/yeni ayrımı için)
export async function loadGameData(me) {
  const [words, cats, stats, lists] = await Promise.all([
    fetchAll(() => sb.from('words').select('id, en, tr, description, synonyms, types, examples, level, category_id').order('id')),
    (async () => (await sb.from('categories').select('id, name').order('name')).data || [])(),
    me.isGuest ? [] : fetchAll(() => sb.from('user_word_stats').select('word_id, asked, correct, wrong, last_asked_at').order('word_id')),
    me.isGuest ? null : loadLists(me, true).catch(() => null),
  ]);
  return { words, cats, stats: new Map(stats.map((s) => [s.word_id, s])), lists };
}

// "Bir daha sorma" listesindeki kelimeler tekli oyunlarda hiç gelmez.
// Bir liste seçiliyse sadece o listedeki kelimeler gelir (seviye, kategori, yeni/eski uygulanmaz).
export function eligibleWords(data, cfg, extra = () => true) {
  const never = neverSet(data.lists);
  const only = cfg.list ? playableLists(data.lists).find((l) => l.id === cfg.list)?.words : null;
  return data.words.filter((w) =>
    !never?.has(w.id) &&
    (only ? only.has(w.id) : (
      (!cfg.levels?.length || cfg.levels.includes(w.level)) &&
      (!cfg.cats?.length || cfg.cats.includes(w.category_id)) &&
      (cfg.age === 'eski' ? data.stats.has(w.id) : cfg.age === 'yeni' ? !data.stats.has(w.id) : true))) &&
    (!cfg.type || TYPES[cfg.type].ok(w)) &&
    extra(w));
}

// "Daha sık sor" listesindeki kelimelerin seçilme şansı 3 kat
export function pickWords(pool, n, data) {
  const often = oftenSet(data?.lists);
  if (!often?.size) return shuffle(pool).slice(0, n);
  return pool.map((w) => [w, Math.random() ** (1 / (often.has(w.id) ? 3 : 1))])
    .sort((a, b) => b[1] - a[1]).slice(0, n).map(([w]) => w);
}

// ---------------------------------------------------------------- soru üretimi
// Bir kelime ve test türü için soru + şıklar üretir.
// Yanlış şıklar: önce aynı testteki kelimeler, sonra aynı tür ve seviye, sonra aynı seviye, en son herhangi bir kelime.
export function buildQuestion(w, type, nOptions, testWords, allWords) {
  let prompt, promptLang, correct, optLang, valueOf, extraBad = () => false;
  switch (type) {
    case 'en_tr':
      prompt = w.en; promptLang = 'en'; correct = pick(w.tr); optLang = 'tr';
      valueOf = (o) => (o.tr.length ? pick(o.tr) : null);
      break;
    case 'tr_en': {
      const m = pick(w.tr);
      prompt = m; promptLang = 'tr'; correct = w.en; optLang = 'en';
      valueOf = (o) => o.en;
      extraBad = (o) => keySet(o.tr).has(key(m));
      break;
    }
    case 'en_desc':
      prompt = w.en; promptLang = 'en'; correct = w.description; optLang = 'en';
      valueOf = (o) => o.description;
      break;
    case 'desc_en':
      prompt = w.description; promptLang = 'en'; correct = w.en; optLang = 'en';
      valueOf = (o) => o.en;
      break;
    case 'syn':
      prompt = w.en; promptLang = 'en'; correct = pick(w.synonyms); optLang = 'en';
      valueOf = (o) => o.en;
      extraBad = (o) => keySet(w.synonyms).has(key(o.en)) || keySet(o.synonyms).has(key(correct));
      break;
    default: throw new Error('Bilinmeyen tür: ' + type);
  }

  const used = new Set([key(correct)]);
  const wrong = [];
  const need = Math.max(1, nOptions - 1);
  const sharesType = (o) => o.types.some((t) => w.types.includes(t));
  const usable = (o) => !conflicts(w, o) && !extraBad(o);

  const take = (cands, limit) => {
    for (const o of shuffle(cands)) {
      if (wrong.length >= limit) break;
      if (!usable(o)) continue;
      const v = valueOf(o);
      if (!v || used.has(key(v))) continue;
      used.add(key(v));
      wrong.push(v);
    }
  };
  // Yanlış şıkların bir kısmı aynı testteki kelimelerden
  take(testWords.filter((o) => sharesType(o)), Math.ceil(need / 2));
  take(allWords.filter((o) => o.level === w.level && sharesType(o)), need);
  take(allWords.filter((o) => o.level === w.level), need);
  take(allWords, need);

  const options = shuffle([{ text: correct, correct: true }, ...wrong.map((t) => ({ text: t, correct: false }))]);
  return { word: w, type, prompt, promptLang, correct, optLang, options };
}

// ---------------------------------------------------------------- kayıt
export async function recordAnswer(me, wordId, game, ok) {
  if (me.isGuest || deletedWords.has(wordId)) return;
  const { error } = await sb.rpc('record_answer', { p_word_id: wordId, p_game: game, p_correct: ok });
  if (error) console.warn('Cevap kaydedilemedi:', error.message);
}

export async function startSession(me, game) {
  if (me.isGuest) return null;
  const { data } = await sb.from('game_sessions').insert({ game }).select('id').single();
  return data?.id ?? null;
}
export async function endSession(id) {
  if (id) await sb.from('game_sessions').update({ ended_at: new Date().toISOString() }).eq('id', id);
}

// Misafir hakkı: oyun başlarken düşer. false dönerse oyun başlamaz.
export async function useGuestPlay(me, game) {
  if (!me.isGuest) return true;
  const { error } = await sb.rpc('start_guest_game', { p_game: game });
  if (!error) return true;
  if (/GUEST_LIMIT/.test(error.message)) toast('Bu oyun için bugünkü 3 hakkın doldu. Üye olursan sınırsız oynayabilirsin.', 5000);
  else toast(trError(error));
  return false;
}
export async function guestRemaining(game) {
  const { data } = await sb.rpc('guest_status');
  const row = (data || []).find((r) => r.game === game);
  return { left: 3 - (row?.used || 0), resetsAt: row?.resets_at };
}

// ---------------------------------------------------------------- ayar ekranı parçaları
export function chips(options, value, { multi = false, onChange } = {}) {
  let val = multi ? new Set(value || []) : value;
  const wrap = h('div', { class: 'chips' });
  const draw = () => {
    wrap.replaceChildren(...options.map(([v, label]) => {
      const active = multi ? val.has(v) : val === v;
      return h('button', {
        type: 'button', class: 'chip-btn' + (active ? ' on' : ''), 'aria-pressed': String(active),
        onclick: () => {
          if (multi) { val.has(v) ? val.delete(v) : val.add(v); }
          else val = v;
          draw(); onChange?.(get());
        },
      }, label);
    }));
  };
  const get = () => (multi ? [...val] : val);
  wrap.get = get;
  wrap.set = (v) => { val = multi ? new Set(v) : v; draw(); };
  draw();
  return wrap;
}

// Hazır sayılar + en sonda elle sayı girilebilen kutu
const COUNTS = [5, 10, 15, 20, 25, 30, 40, 50];
const COUNT_MAX = 500;
export function countPicker(counts, value, onChange, max = COUNT_MAX) {
  const COUNT_MAX_ = max;
  const input = h('input', {
    type: 'number', class: 'count-input', min: 1, max: COUNT_MAX_, step: 1, inputmode: 'numeric',
    placeholder: 'Diğer', 'aria-label': 'Soru sayısını elle gir',
  });
  const c = chips(counts.map((n) => [n, String(n)]), value, { onChange: (v) => { input.value = ''; onChange(v); } });
  if (!counts.includes(value)) input.value = value;
  input.addEventListener('input', () => {
    const n = Math.round(Number(input.value));
    if (!input.value || !(n >= 1)) return;
    const v = Math.min(n, COUNT_MAX_);
    c.set(v); onChange(v);
  });
  input.addEventListener('change', () => {
    const n = Math.round(Number(input.value));
    if (!input.value || !(n >= 1)) { input.value = ''; if (!counts.includes(c.get())) { c.set(10); onChange(10); } return; }
    if (n > COUNT_MAX_) { input.value = COUNT_MAX_; toast(`En fazla ${COUNT_MAX_} soru seçilebilir.`); }
  });
  return h('div', { class: 'chips count-pick' }, c, input);
}

// Açılır kutu ile çoklu seçim (uzun listeler için): arama, tümünü temizle, dışarı tıklayınca kapanır
export function multiSelect(options, value, { all = 'Tümü', unit = 'seçim', onChange } = {}) {
  const coll = new Intl.Collator('tr', { numeric: true, sensitivity: 'base' });
  options = [...options].sort((x, y) => coll.compare(x[1], y[1])); // "Grup 2" "Grup 10"dan önce gelsin
  const val = new Set(value || []);
  const label = h('span', { class: 'ms-label' });
  const btn = h('button', { type: 'button', class: 'ms-btn', 'aria-haspopup': 'listbox', 'aria-expanded': 'false' },
    label, h('span', { class: 'ms-caret', 'aria-hidden': 'true' }, '▾'));
  const search = h('input', { type: 'search', class: 'ms-search', placeholder: 'Ara…' });
  const list = h('div', { class: 'ms-list', role: 'listbox', 'aria-multiselectable': 'true' });
  const clear = h('button', { type: 'button', class: 'btn ghost small' }, 'Seçimi temizle');
  const panel = h('div', { class: 'ms-panel', hidden: true },
    options.length > 8 ? search : null, list, h('div', { class: 'ms-foot' }, clear,
      h('button', { type: 'button', class: 'btn small', onclick: () => toggle(false) }, 'Tamam')));
  const wrap = h('div', { class: 'ms' }, btn, panel);
  const names = new Map(options.map(([v, l]) => [v, l]));

  const drawLabel = () => {
    const sel = [...val].filter((v) => names.has(v));
    label.textContent = !sel.length ? all : sel.length <= 2 ? sel.map((v) => names.get(v)).join(', ') : `${sel.length} ${unit} seçili`;
    wrap.classList.toggle('has', sel.length > 0);
  };
  const drawList = () => {
    const q = search.value.trim().toLocaleLowerCase('tr');
    const shown = options.filter(([, l]) => !q || l.toLocaleLowerCase('tr').includes(q));
    list.replaceChildren(...(shown.length ? shown.map(([v, l]) => {
      const cb = h('input', { type: 'checkbox', checked: val.has(v) });
      cb.addEventListener('change', () => { cb.checked ? val.add(v) : val.delete(v); changed(); });
      return h('label', { class: 'ms-opt' + (val.has(v) ? ' on' : '') }, cb, h('span', {}, l));
    }) : [h('div', { class: 'muted ms-empty' }, 'Sonuç yok')]));
  };
  const changed = () => { drawLabel(); drawList(); onChange?.([...val]); };
  const outside = (e) => { if (!wrap.contains(e.target)) toggle(false); };
  function toggle(open) {
    panel.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
    if (open) { search.value = ''; drawList(); document.addEventListener('pointerdown', outside); if (options.length > 8) search.focus(); }
    else document.removeEventListener('pointerdown', outside);
  }
  btn.addEventListener('click', () => toggle(panel.hidden));
  search.addEventListener('input', drawList);
  wrap.addEventListener('keydown', (e) => { if (e.key === 'Escape') { toggle(false); btn.focus(); } });
  clear.addEventListener('click', () => { val.clear(); changed(); });
  wrap.get = () => [...val];
  drawLabel();
  return wrap;
}

export const section = (label, control, hint) =>
  h('div', { class: 'setup-row' }, h('div', { class: 'setup-label' }, label), control, hint && h('div', { class: 'hint' }, hint));

export function speechPanel() {
  const auto = h('input', { type: 'checkbox', checked: speechSettings.auto });
  auto.addEventListener('change', () => { speechSettings.auto = auto.checked; saveSpeech(); });
  const rate = chips([['normal', 'Normal'], ['slow', 'Yavaş']], speechSettings.rate,
    { onChange: (v) => { speechSettings.rate = v; saveSpeech(); speak('Hello', 'en'); } });
  const accent = chips([['us', 'Amerikan'], ['gb', 'İngiliz']], speechSettings.accent,
    { onChange: (v) => { speechSettings.accent = v; saveSpeech(); speak('Hello', 'en'); } });
  return h('details', { class: 'speech-panel' },
    h('summary', {}, '🔊 Sesli okuma ayarları'),
    h('label', { class: 'check-line' }, auto, ' Her yeni soruyu otomatik oku'),
    section('Okuma hızı', rate),
    section('Aksan', accent));
}

const SETUP_KEY = (id) => 'mme.setup.' + id;

// Günün Tekrarı listesi (menüye dönünce silinir)
const REVIEW_KEY = 'mme.review';
// opts: { label, back (geri dönülecek ekran), count (soru sayısı seçilebilsin mi) }
export function setReview(ids, opts = {}) {
  try { sessionStorage.setItem(REVIEW_KEY, JSON.stringify({ ids, label: '📅 Günün Tekrarı', back: 'gunun-tekrari', ...opts })); } catch {}
}
export function clearReview() { try { sessionStorage.removeItem(REVIEW_KEY); } catch {} }
function readReview() {
  try {
    const r = JSON.parse(sessionStorage.getItem(REVIEW_KEY) || 'null');
    return r?.ids?.length ? { ...r, set: new Set(r.ids) } : null;
  } catch { return null; }
}

/**
 * Ortak ayar ekranı.
 * game: { id, title, icon, desc, fields: ['levels','cats','age','count','choices','type','threshold','cards'],
 *         countLabel, counts, types, defaults, onStart(cfg, words, data, me) }
 */
export async function setupScreen(game, me) {
  mount(h('div', { class: 'splash' }, h('div', { class: 'logo-mark' }, 'M')));
  let data;
  try { data = await loadGameData(me); }
  catch (e) { return mount(gameTop(game.title), message('error', trError(e))); }

  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(SETUP_KEY(game.id)) || '{}'); } catch {}
  const cfg = { levels: [], cats: [], age: me.isGuest ? 'hepsi' : 'yeni', count: 10, choices: 4,
    type: (game.types || Object.keys(TYPES))[0], threshold: 0, cards: true, mode: 'rahat', duration: 3,
    ...game.defaults, ...saved };
  if (me.isGuest) cfg.age = 'hepsi';
  cfg.cats = cfg.cats.filter((id) => data.cats.some((c) => c.id === id));
  let picked = null;
  try { picked = Number(sessionStorage.getItem(PICK_KEY)) || null; sessionStorage.removeItem(PICK_KEY); } catch {}
  if (picked) cfg.list = picked;
  // "Benim için Planla"dan açıldıysa grup ve yeni/eski seçimi hazır gelir
  let preset = null;
  try { preset = JSON.parse(sessionStorage.getItem('mme.plan.preset') || 'null'); sessionStorage.removeItem('mme.plan.preset'); } catch {}
  if (preset?.game === game.id && !picked) {
    cfg.list = null;
    if (game.fields.includes('cats')) cfg.cats = (preset.cats || []).filter((id) => data.cats.some((c) => c.id === id));
    if (game.fields.includes('levels')) cfg.levels = [];
    if (game.fields.includes('age') && !me.isGuest && preset.age) cfg.age = preset.age;
    if (preset.count && game.fields.includes('count')) cfg.count = preset.count;
    if (game.fields.includes('cards') && preset.age === 'eski') cfg.cards = false;
  }
  const nv = neverSet(data.lists);
  const usable = (l) => [...l.words].filter((id) => !nv?.has(id)).length;
  if (cfg.list && !playableLists(data.lists).some((l) => l.id === cfg.list && usable(l))) cfg.list = null;

  // Günün Tekrarı: kelimeler önceden seçildi, filtreler gizlenir
  const review = readReview();
  const rv = review?.set;
  if (rv) {
    Object.assign(cfg, { levels: [], cats: [], age: 'hepsi' });
    const baseExtra = game.extra;
    game = { ...game, extra: (w) => rv.has(w.id) && (!baseExtra || baseExtra(w)),
      fields: game.fields.filter((x) => !['levels', 'cats', 'age', ...(review.count ? [] : ['count'])].includes(x)) };
  }

  const info = h('div', { class: 'pool-info' });
  const refresh = () => {
    const n = eligibleWords(data, cfg, game.extra).length;
    info.className = 'pool-info' + (n ? '' : ' empty');
    info.textContent = n
      ? `Bu seçimlerle ${n} kelime var.` + (n < cfg.count && game.fields.includes('count') ? ` Oyun ${n} kelimeyle oynanacak.` : '')
      : 'Bu seçimlerle uygun kelime yok. Filtreleri değiştir.';
    startBtn.disabled = !n;
  };
  const bind = (k) => (v) => { cfg[k] = v; refresh(); };

  const rows = [];
  const f = game.fields;
  if (f.includes('mode'))
    rows.push(section('Mod', chips([['rahat', 'Rahat mod'], ['5dk', '5 dakika']], cfg.mode, { onChange: bind('mode') }),
      'Rahat: süre sınırı yok · 5 dakika: süre bitince kalan kelimeler bilinmedi sayılır'));
  if (f.includes('duration'))
    rows.push(section('Süre (dakika)', chips([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => [n, String(n)]), cfg.duration, { onChange: bind('duration') })));
  if (f.includes('type')) {
    const types = game.types || Object.keys(TYPES);
    if (!types.includes(cfg.type)) cfg.type = types[0];
    rows.push(section('Tür', chips(types.map((t) => [t, TYPES[t].label]), cfg.type, { onChange: bind('type') })));
  }
  const filterRows = [];
  const lists = rv ? [] : playableLists(data.lists).map((l) => [l, usable(l)]).filter(([, n]) => n).map(([l]) => l);
  if (f.includes('levels') && lists.length) {
    rows.push(section('Liste', chips([[0, 'Tüm kelimeler'], ...lists.map((l) => [l.id, `${LIST_ICON[l.kind]} ${l.name} (${usable(l)})`])], cfg.list || 0, {
      onChange: (v) => { cfg.list = v || null; dimFilters(); refresh(); },
    }), 'Bir liste seçersen sadece o listedeki kelimeler sorulur; seviye, kategori ve yeni/eski seçimleri uygulanmaz.'));
  }
  const dimFilters = () => filterRows.forEach((r) => { r.classList.toggle('dimmed', !!cfg.list); r.toggleAttribute('inert', !!cfg.list); });
  const filterStart = rows.length;
  if (f.includes('levels'))
    rows.push(section('Seviye', chips(LEVELS.map((l) => [l, l]), cfg.levels, { multi: true, onChange: bind('levels') }), 'Hiçbiri seçili değilse hepsi'));
  if (f.includes('cats') && data.cats.length)
    rows.push(section('Kategori', multiSelect(data.cats.map((c) => [c.id, c.name]), cfg.cats,
      { all: 'Tüm kategoriler', unit: 'kategori', onChange: bind('cats') }), 'Hiçbiri seçili değilse hepsi'));
  let cardsChips;
  if (f.includes('age') && !me.isGuest)
    rows.push(section('Kelimeler', chips([['yeni', 'Yeni kelimeler'], ['eski', 'Eski kelimeler']], cfg.age, {
      onChange: (v) => { cfg.age = v; if (cardsChips) { cfg.cards = v === 'yeni' ? (cfg.cards || true) : false; cardsChips.set(cfg.cards); } refresh(); },
    }), 'Yeni: sana hiç sorulmamış · Eski: daha önce sorulmuş'));
  filterRows.push(...rows.slice(filterStart));
  dimFilters();
  if (f.includes('count'))
    rows.push(section(game.countLabel || 'Soru sayısı', countPicker(game.counts || COUNTS, cfg.count, bind('count'))));
  if (f.includes('choices'))
    rows.push(section('Şık sayısı', chips([3, 4, 5, 6].map((n) => [n, String(n)]), cfg.choices, { onChange: bind('choices') })));
  if (f.includes('threshold'))
    rows.push(section('Eşik', chips([[0, 'Eşiksiz'], ...[30, 40, 50, 60, 70, 80, 90].map((p) => [p, '%' + p])], cfg.threshold, { onChange: bind('threshold') }),
      'Her kelime en az 3, en fazla 10 kez sorulur. Eşik seçersen kelime bu orana ulaşana kadar sorulmaya devam eder.'));
  if (f.includes('cards')) {
    cardsChips = chips([[true, 'Kartlar'], ['akis', '📱 Akış'], [false, 'Atla']], cfg.cards, { onChange: bind('cards') });
    rows.push(section('Kart aşaması', cardsChips, 'Testten önce kelimeleri çalış · Kartlar: tek tek çevir · Akış: aşağı kaydırarak gör'));
  }

  const guestNote = h('div');
  if (me.isGuest) guestRemaining(game.id).then(({ left }) => {
    guestNote.replaceChildren(h('div', { class: 'guest-banner' },
      h('span', {}, left > 0 ? `Misafir olarak bu oyun için bugün ${left} hakkın kaldı.` : 'Bu oyun için bugünkü hakların doldu.'),
      h('button', { class: 'btn small', type: 'button', onclick: () => go('kayit') }, 'Üye ol')));
  });

  const startBtn = h('button', { class: 'btn', type: 'button' }, 'Başla');
  startBtn.addEventListener('click', () => busy(startBtn, async () => {
    if (!rv) try { localStorage.setItem(SETUP_KEY(game.id), JSON.stringify(cfg)); } catch {}
    const pool = eligibleWords(data, cfg, game.extra);
    if (!pool.length) return;
    const n = f.includes('count') ? Math.min(cfg.count, pool.length) : pool.length;
    if (game.minWords && pool.length < game.minWords) return toast(game.minWordsMsg || `Bu oyun için en az ${game.minWords} kelime gerekiyor.`, 4000);
    if (!(await useGuestPlay(me, game.id))) return;
    if (f.includes('count') && pool.length < cfg.count) toast(`Seçtiğin filtrelerde ${pool.length} kelime var, oyun ${n} kelimeyle başlıyor.`, 4000);
    game.onStart({ ...cfg }, shuffle(pickWords(pool, n, data)), data, me);
  }));

  mount(
    gameTop(game.title),
    h('div', { class: 'setup-head' },
      h('div', { class: 'ico big', 'aria-hidden': 'true' }, game.icon),
      h('p', { class: 'muted' }, game.desc)),
    rv && h('div', { class: 'review-banner' },
      h('span', {}, `${review.label} · ${rv.size} kelime`),
      h('button', { class: 'btn ghost small', type: 'button', onclick: () => { clearReview(); go(review.back); } }, 'Kelimeleri değiştir')),
    guestNote,
    !rv && resumeBanner(me, game.id),
    h('div', { class: 'card setup' }, ...rows, speechPanel()),
    info,
    startBtn,
  );
  refresh();
}

export function gameTop(title, right) {
  return h('div', { class: 'game-top' },
    h('button', { class: 'btn ghost small', type: 'button', onclick: () => { stopSpeaking(); go('menu'); } }, '← Menü'),
    h('div', { class: 'game-title' }, title),
    right || h('span'));
}

// ---------------------------------------------------------------- soru ekranı
/**
 * q: buildQuestion sonucu. onAnswer(ok, chosenText) cevapta, onNext() sonraki soruya geçerken çağrılır.
 */
export function questionView({ title, progress, q, onAnswer, onNext, onSkip, onQuit, timerStart, countdownEnd, onTimeout, label, badge }) {
  let answered = false;
  const timer = h('span', { class: 'timer' });
  let tick;
  if (countdownEnd) {
    const upd = () => {
      if (!timer.isConnected && tick) { clearInterval(tick); return; } // sayfadan çıkıldı
      const left = countdownEnd - gameNow();
      timer.textContent = '⏳ ' + clock(Math.max(0, left));
      timer.classList.toggle('urgent', left < 15000);
      if (left <= 0) { clearInterval(tick); onTimeout?.(); }
    };
    upd(); tick = setInterval(upd, 250);
  } else if (timerStart) {
    const upd = () => (timer.textContent = '⏱ ' + fmtTime(Date.now() - timerStart));
    upd(); tick = setInterval(upd, 1000);
  }
  const promptLabel = label || {
    en_tr: 'Türkçe karşılığı hangisi?', tr_en: 'İngilizcesi hangisi?', en_desc: 'Bu kelimenin açıklaması hangisi?',
    desc_en: 'Bu açıklama hangi kelimenin?', syn: 'Eş anlamlısı hangisi?',
  }[q.type];

  const optButtons = q.options.map((o) => h('button', {
    type: 'button', class: 'option' + (q.type === 'en_desc' ? ' long' : ''),
  }, h('span', { class: 'opt-text' }, o.text)));
  optButtons.forEach((b, idx) => b.addEventListener('click', () => {
    if (answered) return;
    answered = true;
    const o = q.options[idx];
    b.classList.add(o.correct ? 'right' : 'wrong');
    if (!o.correct) optButtons.forEach((x, i) => q.options[i].correct && x.classList.add('right'));
    optButtons.forEach((x) => (x.disabled = true));
    onAnswer?.(o.correct, o.text);
    pushPrev([qCard, optsBox], { word: q.word, sentence: q.type === 'cumle' ? q.prompt : null });
    setTimeout(() => { clearInterval(tick); onNext?.(); }, o.correct ? 700 : 1600);
  }));
  const buttons = optButtons.map((b, idx) => h('div', { class: 'option-row' }, b, speakBtn(q.options[idx].text, q.optLang)));
  const qCard = h('div', { class: 'question card' },
    badge && h('div', { class: 'q-badge' }, badge),
    h('div', { class: 'q-label' }, promptLabel),
    h('div', { class: 'q-prompt' + (q.type === 'desc_en' ? ' long' : '') }, q.promptNode || q.prompt, speakBtn(q.speakText ?? q.prompt, q.promptLang, 'big')));
  const optsBox = h('div', { class: 'options' }, buttons);
  const hint = hintBox(q);
  if (hint) qCard.append(hint);

  mount(
    h('div', { class: 'game-top' },
      h('button', { class: 'btn ghost small', type: 'button', onclick: async () => {
        if (await confirmQuit()) { clearInterval(tick); stopSpeaking(); onQuit?.(); }
      } }, '✕ Çık'),
      h('div', { class: 'game-title' }, title),
      timer),
    h('div', { class: 'progress-text' }, progress),
    qCard,
    optsBox,
  );
  // Bu kelime için hata bildirilirse soru sayılmaz, sıradakine geçilir
  if (q.word) setFeedbackContext({
    word: q.word, el: optButtons[0],
    onSent: () => { if (answered) return; answered = true; clearInterval(tick); stopSpeaking(); (onSkip || onNext)?.(); },
  });
  if (speechSettings.auto) speak(q.speakText ?? q.prompt, q.promptLang);
}

// 💡 İpucu: kelimenin örnek cümlesini gösterir. Cevap İngilizce kelimenin kendisiyse cümlede gizlenir.
function maskWord(text, en) {
  const parts = String(en || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return text;
  const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // son kelimeye ek alabilir (abandon → abandoned, hardship → hardships)
  const body = parts.map((x, i) => esc(x.replace(/e$/i, '')) + (i === parts.length - 1 ? '\\p{L}*' : '\\p{L}{0,3}')).join('\\s+');
  return text.replace(new RegExp(`(?<![\\p{L}])${body}(?![\\p{L}])`, 'giu'), '_____');
}
function hintBox(q) {
  const ex = (q.word?.examples || []).filter((x) => x && x.trim());
  if (!ex.length || q.type === 'cumle') return null;
  const hide = q.correct && key(q.correct) === key(q.word.en);
  const list = shuffle(ex).map((x) => (hide ? maskWord(x, q.word.en) : x));
  let i = 0;
  const out = h('div', { class: 'hint-text', 'aria-live': 'polite', hidden: true });
  const btn = h('button', { class: 'btn ghost small hint-btn', type: 'button' }, '💡 İpucu');
  btn.addEventListener('click', () => {
    out.hidden = false;
    const t = list[i % list.length];
    out.replaceChildren(...[h('span', {}, t), !hide && speakBtn(t, 'en')].filter(Boolean));
    i++;
    if (list.length > 1) btn.textContent = '💡 Başka örnek';
    if (list.length === 1) btn.disabled = true;
  });
  return h('div', { class: 'hint' }, btn, out);
}

export function confirmQuit(text = 'Oyundan çıkmak istiyor musun? Oyunun kaydedildi; menüdeki "Yarım kalanlar" bölümünden devam edebilirsin.', okLabel = 'Çık') {
  return new Promise((resolve) => {
    const close = (v) => { overlay.remove(); resolve(v); };
    const overlay = h('div', { class: 'modal-bg', onclick: (e) => e.target === overlay && close(false) },
      h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' },
        h('p', {}, text),
        h('div', { class: 'modal-actions' },
          h('button', { class: 'btn secondary small', type: 'button', onclick: () => close(false) }, 'Devam et'),
          h('button', { class: 'btn danger small', type: 'button', onclick: () => close(true) }, okLabel))));
    document.body.append(overlay);
  });
}

// ---------------------------------------------------------------- sonuç ekranı
export function resultView({ title, stats, wrongItems = [], wrongTitle = 'Yanlış bildiklerin', extra, actions, award }) {
  resetPrev();
  // Plan tikleri için: bugün bu oyun bitirildi (Günün Tekrarı ise o da)
  if (award?.game) planMark(award.game);
  if (readReview()) planMark('tekrar');
  mount(
    gameTop(title),
    h('div', { class: 'result card' },
      h('div', { class: 'result-emoji', 'aria-hidden': 'true' }, stats.emoji || '🎉'),
      h('h2', {}, stats.headline),
      h('div', { class: 'stat-grid' }, stats.items.map(([label, value, cls]) =>
        h('div', { class: 'stat ' + (cls || '') }, h('div', { class: 'stat-val' }, value), h('div', { class: 'stat-label' }, label)))),
      award && gamePointsBox(award.me, award.game, award.total, award.correct)),
    extra,
    wrongItems.length ? h('div', { class: 'card wrong-list' },
      h('h3', {}, wrongTitle),
      wrongItems.map((it) => h('div', { class: 'wrong-item' },
        h('div', {}, h('b', {}, it.word.en), speakBtn(it.word.en, 'en'),
          h('div', { class: 'muted' }, it.word.tr.join(', '))),
        it.note && h('span', { class: 'chip bad' }, it.note)))) : null,
    h('div', { class: 'menu-actions' }, actions),
  );
}

// ---------------------------------------------------------------- kelime kartı (tüm bilgiler)
export function wordDetails(w) {
  const line = (text, lang) => h('div', { class: 'd-line' }, h('span', {}, text), speakBtn(text, lang));
  return h('div', { class: 'details' },
    h('div', { class: 'd-head' }, h('b', {}, w.en), speakBtn(w.en, 'en'), h('span', { class: 'wtype' }, ' ' + w.types.join(', '))),
    h('div', { class: 'd-block' }, w.tr.map((t) => line(t, 'tr'))),
    w.description && h('div', { class: 'd-block' }, h('div', { class: 'd-label' }, 'Açıklama'), line(w.description, 'en')),
    w.synonyms.length ? h('div', { class: 'd-block' }, h('div', { class: 'd-label' }, 'Eş anlamlılar'),
      h('div', { class: 'd-line' }, h('span', {}, w.synonyms.join(', ')), speakBtn(w.synonyms.join(', '), 'en'))) : null,
    w.examples.length ? h('div', { class: 'd-block' }, h('div', { class: 'd-label' }, 'Örnekler'), w.examples.map((e) => line(e, 'en'))) : null,
  );
}
