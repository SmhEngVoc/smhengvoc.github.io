// Kullanıcı izleme: ilerleme (gün/hafta/ay), yüzdelik dilimler, dilimden oyun açma
import { h, mount, message, toast, busy } from './ui.js';
import { go } from './app.js';
import { sb, getProfile, trError } from './sb.js';
import { gameTop, chips, fetchAll, setReview, clearReview } from './game.js';
import { loadLists, neverSet } from './lists.js';

const DAY = 86400000;
export const LEARN_MIN = 3; // en az 3 kez sorulan kelime → öğrenildi
const GAMES = [
  ['hizli-test', '⚡', 'Hızlı Test'], ['surpriz-test', '🔀', 'Sürpriz Test'], ['kelime-testi', '📝', 'Kelime Testi'], ['bil-bitir', '🃏', 'Bil Bitir'],
  ['zamana-karsi', '⏱️', 'Zamana Karşı'], ['dogru-yanlis', '✅', 'Doğru mu Yanlış mı?'], ['a-dan-z', '🔤', "A'dan Z'ye"],
  ['kayip-harfler', '🧩', 'Kayıp Harfler'], ['dinle-yaz', '🎧', 'Dinle ve Yaz'],
];
const PERIODS = {
  gun:   { label: 'Günlük',   now: 'Bugün',     prev: 'dün',            buckets: 14, chart: 'Son 14 gün' },
  hafta: { label: 'Haftalık', now: 'Bu hafta',  prev: 'geçen hafta',    buckets: 12, chart: 'Son 12 hafta' },
  ay:    { label: 'Aylık',    now: 'Bu ay',     prev: 'geçen ay',       buckets: 12, chart: 'Son 12 ay' },
};
const MONTHS = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];

// ---------------------------------------------------------------- zaman yardımcıları (yerel saat)
const dayStart = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const weekStart = (t) => { const d = new Date(dayStart(t)); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); }; // Pazartesi
const monthStart = (t) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), 1).getTime(); };
const startOf = { gun: dayStart, hafta: weekStart, ay: monthStart };
function shift(period, t, n) {
  const d = new Date(t);
  if (period === 'gun') d.setDate(d.getDate() + n);
  else if (period === 'hafta') d.setDate(d.getDate() + 7 * n);
  else d.setMonth(d.getMonth() + n);
  return d.getTime();
}
function bucketLabel(period, t) {
  const d = new Date(t);
  if (period === 'ay') return MONTHS[d.getMonth()];
  return `${d.getDate()}.${String(d.getMonth() + 1).padStart(2, '0')}`;
}

// ---------------------------------------------------------------- hesaplamalar
// answers: [{word_id, is_correct, answered_at}] zamana göre sıralı → her kelimenin öğrenildiği an
export function learnedTimes(answers) {
  const run = new Map(), learned = new Map();
  for (const a of answers) {
    if (a.word_id == null || learned.has(a.word_id)) continue;
    const r = run.get(a.word_id) || { n: 0, c: 0 };
    r.n++; if (a.is_correct) r.c++;
    run.set(a.word_id, r);
    if (r.n >= LEARN_MIN) learned.set(a.word_id, new Date(a.answered_at).getTime());
  }
  return learned;
}

// Bir aralıktaki özet [from, to)
export function summarize(d, from, to) {
  const inR = (t) => t >= from && t < to;
  let answered = 0, correct = 0;
  for (const a of d.answers) {
    const t = new Date(a.answered_at).getTime();
    if (inR(t)) { answered++; if (a.is_correct) correct++; }
  }
  let newWords = 0;
  for (const s of d.stats) if (inR(new Date(s.first_asked_at).getTime())) newWords++;
  let learned = 0;
  for (const t of d.learned.values()) if (inR(t)) learned++;
  let ms = 0;
  for (const s of d.sessions) {
    if (!s.ended_at) continue;
    const a = new Date(s.started_at).getTime(), b = new Date(s.ended_at).getTime();
    if (inR(a)) ms += Math.min(Math.max(0, b - a), 2 * 3600000); // tek oturum en fazla 2 saat sayılır
  }
  return { answered, correct, newWords, learned, ms };
}

// Arka arkaya oynanan gün sayısı (bugün ya da dün oynandıysa devam ediyor sayılır)
export function streak(d, now = Date.now()) {
  const days = new Set();
  for (const a of d.answers) days.add(dayStart(new Date(a.answered_at).getTime()));
  for (const s of d.sessions) days.add(dayStart(new Date(s.started_at).getTime()));
  let t = dayStart(now);
  if (!days.has(t)) t = shift('gun', t, -1);
  let n = 0;
  while (days.has(t)) { n++; t = shift('gun', t, -1); }
  return n;
}

// Yüzde yazımı: %37 · küçük değerlerde %0,4
export const pctText = (n, total) => {
  if (!total) return '%0';
  const v = (n / total) * 100;
  return '%' + (v > 0 && v < 10 ? v.toLocaleString('tr', { maximumFractionDigits: 1 }) : Math.round(v));
};

// Kategorilere göre öğrenilen / kalan
export function byCategory(stats, words, cats) {
  const learned = new Set(stats.filter((s) => s.asked >= LEARN_MIN).map((s) => s.word_id));
  const names = new Map(cats.map((c) => [c.id, c.name]));
  const rows = new Map();
  for (const w of words) {
    const key = names.has(w.category_id) ? w.category_id : null;
    const r = rows.get(key) || { name: key == null ? 'Kategorisiz' : names.get(key), total: 0, learned: 0 };
    r.total++; if (learned.has(w.id)) r.learned++;
    rows.set(key, r);
  }
  const list = [...rows.values()].sort((a, b) => (a.name === 'Kategorisiz') - (b.name === 'Kategorisiz') || a.name.localeCompare(b.name, 'tr'));
  const total = words.length, done = list.reduce((n, r) => n + r.learned, 0);
  return { list, total, learned: done };
}

// Dilimler: 0..9 (%0–10 … %90–100), 'az' = 3'ten az sorulan
export function bands(stats, wordIds) {
  const out = { az: [] };
  for (let i = 0; i < 10; i++) out[i] = [];
  for (const s of stats) {
    if (!wordIds.has(s.word_id) || !s.asked) continue;
    if (s.asked < LEARN_MIN) { out.az.push(s.word_id); continue; }
    out[Math.min(9, Math.floor((s.correct / s.asked) * 10 + 1e-9))].push(s.word_id);
  }
  return out;
}

const fmtDur = (ms) => {
  const m = Math.round(ms / 60000);
  return m < 60 ? `${m} dk` : `${Math.floor(m / 60)} sa ${m % 60} dk`;
};

async function loadData() {
  const [answers, stats, sessions, words, cats] = await Promise.all([
    fetchAll(() => sb.from('answer_log').select('word_id, is_correct, answered_at').order('answered_at')),
    fetchAll(() => sb.from('user_word_stats').select('word_id, asked, correct, wrong, first_asked_at, last_asked_at').order('word_id')),
    fetchAll(() => sb.from('game_sessions').select('started_at, ended_at').order('started_at')),
    fetchAll(() => sb.from('words').select('id, category_id').order('id')),
    (async () => (await sb.from('categories').select('id, name').order('name')).data || [])(),
  ]);
  return { answers, stats, sessions, words, cats, wordIds: new Set(words.map((w) => w.id)), learned: learnedTimes(answers) };
}

// ---------------------------------------------------------------- ekran
let period = 'gun';
let picked = new Set();

export async function progressScreen() {
  const me = await getProfile();
  if (!me) return go('giris');
  if (me.isGuest) return go('menu');
  clearReview();
  mount(h('div', { class: 'splash' }, h('div', { class: 'logo-mark' }, 'M')));
  let d;
  try { d = await loadData(); d.known = await loadLists(me, true).then((st) => neverSet(st)?.size || 0).catch(() => 0); }
  catch (e) { return mount(gameTop('İlerlemem'), message('error', trError(e))); }

  const statsBox = h('div');
  const chartBox = h('div', { class: 'card chart-card' });
  const drawProgress = () => {
    const P = PERIODS[period];
    const now = Date.now();
    const cur0 = startOf[period](now), cur1 = shift(period, cur0, 1);
    const cur = summarize(d, cur0, cur1);
    const prev = summarize(d, shift(period, cur0, -1), cur0);
    const pct = (s) => (s.answered ? Math.round((s.correct / s.answered) * 100) : null);
    const cmp = (a, b, fmt = (x) => x) => (b == null ? '' : `${P.prev}: ${fmt(b)}`);
    const tile = (label, value, sub, cls = '') =>
      h('div', { class: 'stat ' + cls }, h('div', { class: 'stat-val' }, value), h('div', { class: 'stat-label' }, label),
        sub && h('div', { class: 'stat-sub' }, sub));
    statsBox.replaceChildren(
      h('h3', { class: 'sub-h' }, P.now),
      h('div', { class: 'stat-grid three' },
        tile('Cevaplanan soru', cur.answered, cmp(cur.answered, prev.answered)),
        tile('Doğru oranı', pct(cur) == null ? '–' : '%' + pct(cur), pct(prev) == null ? '' : `${P.prev}: %${pct(prev)}`, 'ok'),
        tile('Yeni tanışılan', cur.newWords, cmp(cur.newWords, prev.newWords)),
        tile('Öğrenilen', cur.learned, cmp(cur.learned, prev.learned), 'ok'),
        tile('Oynama süresi', fmtDur(cur.ms), `${P.prev}: ${fmtDur(prev.ms)}`),
        tile('Seri', streak(d) + ' gün', 'arka arkaya oynanan', 'info')));

    // Grafik: her dönem için doğru/yanlış yığılmış sütun
    const cols = [];
    let t = shift(period, cur0, -(P.buckets - 1));
    for (let i = 0; i < P.buckets; i++) {
      const s = summarize(d, t, shift(period, t, 1));
      cols.push({ t, ...s });
      t = shift(period, t, 1);
    }
    const max = Math.max(1, ...cols.map((c) => c.answered));
    chartBox.replaceChildren(
      h('div', { class: 'chart-head' }, h('b', {}, P.chart + ' · cevaplanan soru'),
        h('span', { class: 'legend' }, h('i', { class: 'lg ok' }), 'doğru', h('i', { class: 'lg bad' }), 'yanlış')),
      h('div', { class: 'bars' }, cols.map((c) => h('div', {
        class: 'bar-col', title: `${bucketLabel(period, c.t)}: ${c.answered} soru, ${c.correct} doğru`,
      },
        h('div', { class: 'bar-n' }, c.answered || ''),
        h('div', { class: 'bar' },
          h('div', { class: 'bar-bad', style: `height:${((c.answered - c.correct) / max) * 100}%` }),
          h('div', { class: 'bar-ok', style: `height:${(c.correct / max) * 100}%` })),
        h('div', { class: 'bar-x' }, bucketLabel(period, c.t))))));
  };

  // Öğrenilen kelimeler: toplam ve kategori kategori
  const C = byCategory(d.stats, d.words, d.cats);
  const meter = (n, t) => h('div', { class: 'cat-meter' }, h('div', { class: 'cat-fill', style: `width:${t ? (n / t) * 100 : 0}%` }));
  const learnBox = h('div', { class: 'card learn-card' },
    h('div', { class: 'learn-total' },
      h('div', {}, h('b', { class: 'learn-n' }, C.learned), ` / ${C.total} kelime öğrenildi`),
      h('b', { class: 'learn-pct' }, pctText(C.learned, C.total))),
    meter(C.learned, C.total),
    h('p', { class: 'muted small' }, `En az ${LEARN_MIN} kez sorulan kelimeler öğrenilmiş sayılır.`),
    d.known ? h('div', { class: 'learn-known' },
      h('span', {}, '🚫 ', h('b', {}, d.known), ' kelimeyi zaten biliyorsun'),
      h('span', { class: 'muted small' }, '"Bir daha sorma" dediğin kelimeler ayrı tutulur; öğrenilenlere ve puana eklenmez.')) : null,
    h('details', { class: 'cat-details' },
      h('summary', {}, `Kategorilere göre gör (${C.list.length} kategori)`),
      h('div', { class: 'cat-table', role: 'table', 'aria-label': 'Kategorilere göre öğrenilen kelimeler' },
      h('div', { class: 'cat-row head', role: 'row' },
        h('span', { role: 'columnheader' }, 'Kategori'), h('span', { role: 'columnheader' }, 'Öğrenilen'),
        h('span', { role: 'columnheader' }, 'Kalan'), h('span', { role: 'columnheader' }, 'Oran')),
      C.list.map((r) => h('div', { class: 'cat-row', role: 'row' },
        h('span', { class: 'cat-name', role: 'cell' }, r.name, meter(r.learned, r.total)),
        h('span', { role: 'cell' }, `${r.learned} / ${r.total}`),
        h('span', { role: 'cell' }, r.total - r.learned),
        h('b', { role: 'cell' }, pctText(r.learned, r.total)))))));

  // Dilimler
  const B = bands(d.stats, d.wordIds);
  picked = new Set([...picked].filter((k) => B[k]?.length));
  const keys = [...Array(10).keys(), 'az'];
  const bandBox = h('div');
  const gameBox = h('div');
  const pickedIds = () => [...picked].flatMap((k) => B[k]);
  const bandLabel = (k) => (k === 'az' ? 'Az sorulan' : `%${k * 10}–${k * 10 + 10}`);
  const drawBands = () => {
    const total = keys.reduce((n, k) => n + B[k].length, 0);
    bandBox.replaceChildren(
      total ? h('div', { class: 'band-grid' }, keys.map((k) => {
        const n = B[k].length;
        const on = picked.has(k);
        return h('button', {
          type: 'button', class: 'band' + (on ? ' on' : '') + (k === 'az' ? ' az' : ''), disabled: !n,
          'aria-pressed': String(on),
          onclick: () => { on ? picked.delete(k) : picked.add(k); drawBands(); },
        },
          h('div', { class: 'band-meter' }, h('div', {
            class: 'band-fill', style: k === 'az' ? 'width:100%' : `width:${k * 10 + 10}%`,
          })),
          h('span', { class: 'band-name' }, bandLabel(k)),
          h('b', { class: 'band-n' }, n));
      }))
        : message('info', 'Henüz sana hiç kelime sorulmamış. Oyun oynadıkça kelimelerin burada başarına göre dilimlere ayrılacak.'));
    const ids = pickedIds();
    gameBox.replaceChildren(ids.length
      ? h('div', { class: 'review-games' },
        h('h3', {}, `Seçtiğin dilimlerde ${ids.length} kelime var. Hangi oyunla çalışmak istersin?`),
        h('div', { class: 'games' }, GAMES.map(([id, ico, name]) => h('button', {
          class: 'game', type: 'button',
          onclick: () => {
            setReview(ids, { label: '📈 ' + [...picked].sort((a, b) => (a === 'az') - (b === 'az') || a - b).map(bandLabel).join(', '), back: 'ilerleme', count: true });
            go(id);
          },
        }, h('div', { class: 'ico', 'aria-hidden': 'true' }, ico), h('h3', {}, name)))))
      : total ? h('p', { class: 'muted center' }, 'Bir ya da birden fazla dilim seç, sonra oyunu seç.') : null);
  };

  mount(
    gameTop('İlerlemem'),
    h('div', { class: 'filters center' }, chips(Object.entries(PERIODS).map(([k, p]) => [k, p.label]), period,
      { onChange: (v) => { period = v; drawProgress(); } })),
    h('h3', { class: 'sub-h' }, 'Öğrendiğin kelimeler'),
    learnBox,
    statsBox,
    chartBox,
    h('h3', { class: 'sub-h' }, 'Kelimelerini ne kadar biliyorsun?'),
    h('p', { class: 'muted small' }, `Her kelimenin başarısı: doğru ÷ sorulma. ${LEARN_MIN} kezden az sorulanlar "Az sorulan" grubunda.`),
    bandBox,
    gameBox,
    h('p', { class: 'privacy' }, '🔒 Uygulama içinde senden başka kimse istatistiklerini göremez.'),
    h('details', { class: 'card danger-zone' },
      h('summary', {}, 'Geçmişimi sil'),
      h('p', { class: 'muted' }, 'Tüm cevap geçmişin, kelime istatistiklerin, deneme sonuçların, oyun süren ve serin kalıcı olarak silinir. Kelimelerin hepsi sana yeniymiş gibi görünür. Bu işlem geri alınamaz.'),
      h('button', { class: 'btn danger small', type: 'button', onclick: (e) => resetStats(e.currentTarget) }, 'İstatistiklerimi sıfırla')),
  );
  drawProgress();
  drawBands();
}

// ---------------------------------------------------------------- geçmişi silme
function resetStats(btn) {
  const close = () => bg.remove();
  const word = h('input', { placeholder: 'SIFIRLA', 'aria-label': 'Onay için SIFIRLA yaz', autocomplete: 'off' });
  const ok = h('button', { class: 'btn danger small', type: 'button', disabled: true }, 'Kalıcı olarak sil');
  word.addEventListener('input', () => (ok.disabled = word.value.trim().toLocaleUpperCase('tr') !== 'SIFIRLA'));
  ok.addEventListener('click', () => busy(ok, async () => {
    const { error } = await sb.rpc('reset_my_stats');
    if (!error) await sb.rpc('reset_my_exam_stats');
    if (error) return toast(trError(error));
    close();
    toast('Geçmişin silindi. Yeni bir başlangıç! 🌱', 4000);
    progressScreen();
  }));
  const bg = h('div', { class: 'modal-bg', onclick: (e) => e.target === bg && close() },
    h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Geçmişi sil' },
      h('h2', { style: 'margin:0 0 8px; font-size:20px' }, 'Geçmişin silinsin mi?'),
      h('p', {}, 'Tüm istatistiklerin kalıcı olarak silinecek. Onaylamak için kutuya ', h('b', {}, 'SIFIRLA'), ' yaz.'),
      word,
      h('div', { class: 'modal-actions' },
        h('button', { class: 'btn secondary small', type: 'button', onclick: close }, 'Vazgeç'), ok)));
  document.body.append(bg);
  word.focus();
}
