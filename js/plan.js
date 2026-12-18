// 📋 Benim için Planla — günlük çalışma çizelgesi (sadece üyeler)
// Plan sunucuda (study_plans, plan_days); günün maddelerini burada üretiriz, tikler otomatik atılır.
import { h, mount, toast, busy, message, trDay, planMarks } from './ui.js';
import { go } from './app.js';
import { sb, getProfile, trError } from './sb.js';
import { gameTop, fetchAll, chips, section, setReview } from './game.js';
import { loadLists, neverSet } from './lists.js';
import { celebrate } from './points.js';

export const TEMPO = {
  kolay: { label: 'Kolay', min: 3, hint: 'Yeni kelime başına ~3 dakika: daha çok tekrar, daha yavaş ilerleme' },
  orta: { label: 'Orta', min: 2, hint: 'Yeni kelime başına ~2 dakika' },
  zor: { label: 'Zor', min: 1.5, hint: 'Yeni kelime başına ~1,5 dakika: hızlı ilerleme' },
};
const DOW = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
const DOW_SHORT = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
const DOW_ORDER = [1, 2, 3, 4, 5, 6, 0];
// Tekrar oyunları her gün sırayla değişir (listedeki her kelimeyi soran oyunlar; Dinle ve Yaz ile Çengel Bulmaca hariç)
const REV = [
  ['hizli_test', 'hizli-test', '⚡', 'Hızlı Test'], ['bil_bitir', 'bil-bitir', '🃏', 'Bil Bitir'],
  ['surpriz_test', 'surpriz-test', '🔀', 'Sürpriz Test'], ['kayip_harfler', 'kayip-harfler', '🧩', 'Kayıp Harfler'],
  ['dogru_yanlis', 'dogru-yanlis', '✅', 'Doğru mu Yanlış mı?'], ['kelime_testi', 'kelime-testi', '📝', 'Kelime Testi'],
];
export const PRESET_KEY = 'mme.plan.preset';
const FEED_MODE_KEY = 'mme.feed.mode';
const FEED_SEEN_KEY = 'mme.feed.seen';
const GROUP_DONE_KEY = 'mme.plan.groups';

// ---------------------------------------------------------------- yardımcılar
const rpc = async (fn, args) => { const { data, error } = await sb.rpc(fn, args); if (error) throw error; return data; };
const addDays = (s, n) => { const d = new Date(s + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const dowOf = (s) => new Date(s + 'T12:00:00Z').getUTCDay();
const dayStart = (s) => new Date(s + 'T00:00:00+03:00').getTime();
const fmtDate = (s, opt = { day: 'numeric', month: 'long' }) => new Date(s + 'T12:00:00Z').toLocaleDateString('tr', { ...opt, timeZone: 'UTC' });
const fmt = (n) => Number(n || 0).toLocaleString('tr');
const natural = (a, b) => a.name.localeCompare(b.name, 'tr', { numeric: true });

export const perDayOf = (minutes, tempo) => Math.max(1, Math.round(minutes / TEMPO[tempo].min));
// n çalışma günü takvimde kaç gün sürer (telafi günleri çalışma günü sayılmaz)
function calendarFor(study, makeup, from) {
  let d = from, c = 0, total = 0;
  while (c < study && total < 3650) { if (dowOf(d) !== makeup) c++; total++; d = addDays(d, 1); }
  return { days: total, end: addDays(d, -1) };
}
const studyDaysIn = (days, makeup, from) => { let c = 0; for (let i = 0; i < days; i++) if (dowOf(addDays(from, i)) !== makeup) c++; return c; };

function readSeen() { try { return new Set(JSON.parse(localStorage.getItem(FEED_SEEN_KEY) || '[]')); } catch { return new Set(); } }

// Kelimeler (id + grup), kullanıcının sorulan kelimeleri (ne zaman, kaç kez, kaç yanlış) ve listeler
async function loadData(me) {
  const [words, catsR, stats, lists] = await Promise.all([
    fetchAll(() => sb.from('words').select('id, category_id').order('id')),
    sb.from('categories').select('id, name'),
    fetchAll(() => sb.from('user_word_stats').select('word_id, asked, correct, wrong, first_asked_at, last_asked_at').order('word_id')),
    loadLists(me, true).catch(() => null),
  ]);
  const never = neverSet(lists) || new Set();
  const often = lists?.lists?.find((l) => l.kind === 'often')?.words || new Set();
  const stat = new Map(stats.map((s) => [s.word_id, new Date(s.first_asked_at).getTime()]));
  const info = new Map(stats.map((s) => [s.word_id, { asked: s.asked, correct: s.correct, wrong: s.wrong, last: new Date(s.last_asked_at).getTime() }]));
  const byCat = new Map();
  for (const w of words) if (w.category_id != null) (byCat.get(w.category_id) || byCat.set(w.category_id, []).get(w.category_id)).push(w.id);
  const cats = (catsR.data || []).filter((c) => byCat.has(c.id)).sort(natural);
  const newIds = (cat) => (byCat.get(cat) || []).filter((id) => !stat.has(id) && !never.has(id));
  const left = (cat) => newIds(cat).length;
  const hasOld = (cat) => (byCat.get(cat) || []).some((id) => stat.has(id) && !never.has(id));
  const avail = cats.reduce((n, c) => n + left(c.id), 0);
  return { byCat, cats, stat, info, never, often, newIds, left, hasOld, avail };
}

// Hedefe yetecek kadar grup: önce eldekiler, sonra sıradaki gruplar (yeni kelimesi olanlar)
function pickGroups(D, need, keep = []) {
  const out = keep.map((g) => ({ ...g }));
  let sum = out.reduce((n, g) => n + D.left(g.id), 0);
  for (const c of D.cats) {
    if (sum >= need) break;
    if (out.some((g) => g.id === c.id)) continue;
    const l = D.left(c.id);
    if (!l) continue;
    out.push({ id: c.id, name: c.name, n: l });
    sum += l;
  }
  return { groups: out, sum };
}

// Plandaki gruplarda plan başladıktan sonra öğrenilen + "Bir daha sorma" (ayrı tutulur)
function planCounts(plan, D) {
  const t0 = new Date(plan.created_at).getTime();
  let learned = 0, known = 0;
  for (const g of plan.groups) for (const id of D.byCat.get(g.id) || []) {
    if (D.never.has(id)) known++;
    else if ((D.stat.get(id) || 0) >= t0) learned++;
  }
  return { learned, known };
}

// ---------------------------------------------------------------- günün maddeleri
const DAY = 86400000;
const REVIEW_AFTER = 7; // bu kadar gündür sorulmayan kelime öne alınır
// Günlük tekrar sayısı tempoya göre: Kolay tempoda yeni kelime başına daha çok tekrar
const REVIEW_FACTOR = { kolay: 2, orta: 1.5, zor: 1 };
export const reviewCount = (plan) => Math.min(50, Math.max(10, Math.round(plan.per_day * (REVIEW_FACTOR[plan.tempo] || 1.5))));

// Tekrar listesi: bütün eski kelimeler arasından (grup fark etmez) en çok yanlış yapılanlar,
// 7+ gündür sorulmayanlar ve "Daha sık sor" listesindekiler önce. Bugün zaten sorulanlar ve "Bir daha sorma" hariç.
export function pickReviewIds(D, n, start) {
  const now = Date.now();
  const rows = [];
  for (const [id, s] of D.info) {
    if (D.never.has(id) || !s.asked || s.last >= start) continue;
    const wrongRate = s.wrong / s.asked;
    const days = (now - s.last) / DAY;
    const score = wrongRate * 4 + Math.min(s.wrong, 6) * 0.4
      + (days >= REVIEW_AFTER ? 2 + Math.min(days - REVIEW_AFTER, 60) / 20 : days / REVIEW_AFTER)
      + (D.often.has(id) ? 1.5 : 0);
    rows.push([id, score]);
  }
  rows.sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  return rows.slice(0, n).map((r) => r[0]);
}

// Günün yeni kelimeleri: şimdiki grubun kalanları, yetmezse sıradaki gruplardan tamamlanır
function pickNew(groups, D, need) {
  const parts = [];
  for (const g of groups) {
    if (need <= 0) break;
    const ids = D.newIds(g.id).slice(0, need);
    if (!ids.length) continue;
    parts.push({ cat: g.id, name: g.name, n: ids.length, ids });
    need -= ids.length;
  }
  return parts;
}

function newItem(id, parts, label) {
  const ids = parts.flatMap((p) => p.ids);
  return { id, kind: 'new', n: ids.length, ids, cats: parts.map((p) => p.cat), game: 'kelime_testi', route: 'kelime-testi',
    label: `📝 Kelime Testi: ${parts.map((p) => `${p.name} grubundan ${p.n}`).join(' + ')} yeni kelime${label || ''}` };
}

function buildItems(plan, D, today) {
  const makeup = dowOf(today) === plan.makeup_dow;
  const start = dayStart(today);
  const prev = plan.days.filter((d) => d.day < today);
  const studyCount = prev.length; // tekrar oyunu her gün değişsin
  const hadAkis = (cat) => prev.some((d) => d.items.some((i) => i.kind === 'akis' && i.cat === cat));
  const akis = (p) => ({ id: `akis-${p.cat}`, kind: 'akis', cat: p.cat, manual: true, label: `📱 Kelime Akışı: ${p.name} grubuna göz at, bildiklerine 🚫 koy` });
  const review = (id, n, k, note) => {
    const ids = pickReviewIds(D, n, start);
    if (!ids.length) return null;
    const [game, route, ico, name] = REV[k % REV.length];
    return { id, kind: 'review', game, route, ids, n: ids.length, label: `${ico} ${name}: ${ids.length} eski kelimeyi tekrar et${note || ''}` };
  };
  const cumle = { id: 'cumle', kind: 'game', game: 'cumle', route: 'cumle', label: '✍️ Cümle Tamamlama: 1 oyun' };
  const items = [];

  if (!makeup) {
    const parts = pickNew(plan.groups, D, plan.per_day);
    for (const p of parts) if (!hadAkis(p.cat)) items.push(akis(p));
    if (parts.length) items.push(newItem('new', parts));
    const r = review('rev', reviewCount(plan), studyCount, ' (en çok yanlış yaptıkların ve 1 haftadır sorulmayanlar önce)');
    if (r) items.push(r);
    if (items.length) items.push(cumle);
    return items;
  }

  // Telafi günü: yeni grup açılmaz; bu haftadan kalanlar, yetişemediğin yeni kelimeler, geniş tekrar, deneme
  const week = prev.filter((d) => d.kind === 'study' && d.day >= addDays(today, -6));
  const seen = new Set(['cumle']);
  let missedNew = 0;
  for (const d of week) for (const it of d.items) {
    if (d.done[it.id] || it.optional) continue;
    if (it.kind === 'new') { missedNew += it.n; continue; }
    if (it.kind === 'review' || it.kind === 'game') continue; // tekrar bugün yeniden seçilir
    const key = it.kind + (it.cat || '');
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({ ...it, id: ('m-' + it.id).slice(0, 40), label: it.label + ' · bu haftadan kalan' });
  }
  if (missedNew) {
    const parts = pickNew(plan.groups, D, missedNew);
    if (parts.length) items.push(newItem('m-new', parts, ' · bu haftadan kalan'));
  }
  const r = review('rev', Math.min(80, reviewCount(plan) * 2), studyCount, ' (haftalık geniş tekrar)');
  if (r) items.push(r);
  items.push(cumle);
  items.push({ id: 'deneme', kind: 'deneme', route: 'denemeler', optional: true, label: '📄 Haftalık deneme: bir deneme çöz, 🎯 analizine bak' });
  items.push({ id: 'oda', kind: 'oda', route: 'oda', optional: true, manual: true, label: '👥 Arkadaşlarınla Birlikte Oyna' });
  return items;
}

// ---------------------------------------------------------------- otomatik tik
// Bugün yapılanları bulur: bu cihazdaki işaretler + sunucudaki puan defteri (başka cihazdan oynananlar)
async function detect(day, D, today) {
  const start = dayStart(today);
  const marks = planMarks();
  const games = new Set(marks);
  let exam = marks.has('deneme'), oda = marks.has('oda');
  const { data: pts } = await sb.from('points_log').select('reason, note').gte('created_at', new Date(start).toISOString());
  for (const p of pts || []) {
    if (p.reason === 'game') games.add(String(p.note || '').split(' ')[0]);
    if (p.reason === 'exam') exam = true;
    if (p.reason === 'room') oda = true;
  }
  const seen = readSeen();
  const prog = {};
  const ok = new Set();
  const askedToday = (id) => (D.info.get(id)?.last || 0) >= start;
  for (const it of day.items) {
    const ids = D.byCat.get(it.cat) || [];
    if (it.kind === 'new' && it.ids) {
      // Seçilen kelimelerin hepsi soruldu (ya da "Bir daha sorma" yapıldı)
      const n = it.ids.filter((id) => D.stat.has(id) || D.never.has(id)).length;
      prog[it.id] = `${n} / ${it.n}`;
      if (n >= it.n) ok.add(it.id);
    } else if (it.kind === 'new') { // eski biçim (tek grup)
      const n = ids.filter((id) => (D.stat.get(id) || 0) >= start).length;
      prog[it.id] = `${Math.min(n, it.n)} / ${it.n}`;
      if (n >= it.n || D.left(it.cat) === 0) ok.add(it.id);
    } else if (it.kind === 'review') {
      const need = Math.ceil(it.n * 0.8);
      const n = it.ids.filter(askedToday).length;
      prog[it.id] = `${Math.min(n, need)} / ${need}`;
      if (n >= need) ok.add(it.id);
    } else if (it.kind === 'akis') {
      const base = ids.filter((id) => !D.stat.has(id) || D.stat.get(id) >= start);
      const need = Math.max(1, Math.ceil(base.length * 0.8));
      const have = base.filter((id) => seen.has(id)).length;
      prog[it.id] = `${Math.min(have, need)} / ${need}`;
      if (have >= need) ok.add(it.id);
    } else if (it.kind === 'game') { if (games.has(it.game)) ok.add(it.id); }
    else if (it.kind === 'tekrar') { if (marks.has('tekrar')) ok.add(it.id); }
    else if (it.kind === 'deneme') { if (exam) ok.add(it.id); }
    else if (it.kind === 'oda') { if (oda) ok.add(it.id); }
  }
  return { ok, prog };
}

// Ödüller: biten gruplar (+30) ve plan sonu (+100) — sunucu kontrol eder, aynı ödül iki kez verilmez
async function checkRewards(plan, D) {
  let asked = {};
  try { asked = JSON.parse(localStorage.getItem(GROUP_DONE_KEY) || '{}'); } catch {}
  for (const g of plan.groups) {
    const key = plan.id + '-' + g.id;
    if (asked[key] || D.left(g.id) > 0) continue;
    try { const p = await rpc('plan_award_group', { p_cat: g.id }); if (p) celebrate(`🎉 ${g.name} grubu bitti! +${p} ⭐`, 4000); asked[key] = 1; } catch {}
  }
  try { localStorage.setItem(GROUP_DONE_KEY, JSON.stringify(asked)); } catch {}
  const c = planCounts(plan, D);
  const allDone = plan.groups.every((g) => D.left(g.id) === 0);
  if (allDone || c.learned + c.known >= plan.target_words) {
    try {
      const r = await rpc('plan_finish');
      if (r?.finished) { if (r.points) celebrate(`🏆 Planını tamamladın! +${r.points} ⭐`, 5000); return true; }
    } catch {}
  }
  return false;
}

// Plan grupları hedefe yetmiyorsa ("Bir daha sorma" ile azaldıysa) sıradaki gruplar eklenir
async function extendGroups(plan, D) {
  const c = planCounts(plan, D);
  const need = plan.target_words - c.learned - c.known;
  const have = plan.groups.reduce((n, g) => n + D.left(g.id), 0);
  if (need <= have) return plan;
  const pg = pickGroups(D, need, plan.groups);
  if (pg.groups.length === plan.groups.length) return plan;
  const keys = ['minutes', 'tempo', 'goal_type', 'goal', 'per_day', 'target_words', 'makeup_dow'];
  const p = Object.fromEntries(keys.map((k) => [k, plan[k]]));
  p.groups = pg.groups.map(({ id, name, n }) => ({ id, name, n }));
  try { return await rpc('plan_save', { p }); } catch { return plan; }
}

// Plan + bugünün satırı (yoksa açılır) + otomatik tikler
async function loadToday(me) {
  let plan = await rpc('plan_get');
  if (!plan || plan.status !== 'active') return { plan };
  const D = await loadData(me);
  const today = plan.today || trDay();
  if (await checkRewards(plan, D)) return { plan: await rpc('plan_get'), D };
  if (!plan.days.some((d) => d.day === today)) {
    plan = await extendGroups(plan, D);
    plan = await rpc('plan_open_day', { p_items: buildItems(plan, D, today) });
  }
  let day = plan.days.find((d) => d.day === today);
  const { ok, prog } = await detect(day, D, today);
  let pts = 0;
  for (const id of ok) {
    if (day.done[id]) continue;
    try { const r = await rpc('plan_tick', { p_item: id, p_on: true }); day = { ...day, done: r.done, completed_at: r.completed ? (day.completed_at || new Date().toISOString()) : null }; pts += r.points || 0; } catch {}
  }
  if (pts) celebrate(`📋 Günün planını tamamladın! +${pts} ⭐`, 4000);
  plan.days = plan.days.map((d) => (d.day === today ? day : d));
  return { plan, D, today, day, prog };
}

// ---------------------------------------------------------------- bir maddeyi aç
function openItem(it) {
  if (it.kind === 'akis') {
    try { localStorage.setItem(FEED_MODE_KEY, JSON.stringify({ mode: 'yeni', cats: [it.cat] })); } catch {}
    return go('akis');
  }
  // Seçilmiş kelimelerle açılır (yeni kelimeler ya da tekrar listesi); ayarlarda kelime sayısı listeye eşitlenir
  if (it.ids?.length) {
    setReview(it.ids, { label: it.kind === 'new' ? '📋 Planın yeni kelimeleri' : '📋 Planın tekrar listesi', back: 'plan', plan: true });
    try { sessionStorage.setItem(PRESET_KEY, JSON.stringify({ game: it.game, cats: [], age: 'hepsi', count: it.ids.length })); } catch {}
    return go(it.route);
  }
  if (it.kind === 'new' || (it.kind === 'game' && it.game !== 'cumle')) {
    try {
      sessionStorage.setItem(PRESET_KEY, JSON.stringify({
        game: it.game, cats: it.cats || (it.cat ? [it.cat] : []), age: it.kind === 'new' ? 'yeni' : 'eski', count: it.n || null,
      }));
    } catch {}
  }
  go(it.route);
}

function streakOf(plan, today) {
  const map = new Map(plan.days.map((d) => [d.day, d]));
  const start = trDay(new Date(plan.created_at));
  let n = map.get(today)?.completed_at ? 1 : 0;
  for (let d = addDays(today, -1); d >= start; d = addDays(d, -1)) {
    const r = map.get(d);
    if (r?.completed_at) { n++; continue; }
    if (dowOf(d) === plan.makeup_dow) continue; // telafi günü seriyi bozmaz
    break;
  }
  return n;
}

// Günün listesi (ana sayfa ve plan sayfası ortak)
function dayList(st, me, redraw) {
  const { plan, day, prog } = st;
  if (!day.items.length) return h('p', { class: 'muted' }, 'Bugün için yapılacak bir şey kalmadı. 🎉');
  return h('ul', { class: 'plan-items' }, day.items.map((it) => {
    const done = !!day.done[it.id];
    const tick = h('button', {
      class: 'plan-tick' + (done ? ' on' : '') + (it.manual ? ' manual' : ''), type: 'button',
      'aria-label': (done ? 'Yapıldı: ' : 'Yapılmadı: ') + it.label + (it.manual ? ' (dokunarak işaretleyebilirsin)' : ''),
      title: it.manual ? 'Dokunarak işaretleyebilirsin' : 'Oynayınca otomatik işaretlenir',
      disabled: !it.manual,
    }, done ? '✓' : '');
    if (it.manual) tick.addEventListener('click', () => busy(tick, async () => {
      try {
        const r = await rpc('plan_tick', { p_item: it.id, p_on: !done });
        day.done = r.done; day.completed_at = r.completed ? (day.completed_at || new Date().toISOString()) : null;
        if (r.points) celebrate(`📋 Günün planını tamamladın! +${r.points} ⭐`, 4000);
        redraw();
      } catch (e) { toast(trError(e), 4000); }
    }));
    return h('li', { class: 'plan-item' + (done ? ' done' : '') },
      tick,
      h('div', { class: 'plan-text' },
        h('span', {}, it.label),
        h('span', { class: 'muted small' }, [it.optional && 'isteğe bağlı', !done && prog?.[it.id]].filter(Boolean).join(' · '))),
      h('button', { class: 'btn small secondary', type: 'button', onclick: () => openItem(it) }, done ? 'Yine aç' : 'Aç'));
  }));
}

function dayHead(st) {
  const { plan, day, today } = st;
  const req = day.items.filter((i) => !i.optional);
  const n = req.filter((i) => day.done[i.id]).length;
  const studyNo = plan.days.filter((d) => d.kind === 'study' && d.day <= today).length;
  return h('div', { class: 'plan-head' },
    h('b', {}, day.kind === 'makeup' ? '🔁 Telafi günü' : `📋 Bugünkü planın · Gün ${studyNo}`),
    h('span', { class: 'plan-prog' + (n === req.length ? ' ok' : '') }, day.completed_at ? '✓ Tamam · +15 ⭐' : `${n} / ${req.length}`));
}

// ---------------------------------------------------------------- ana sayfa kartı
export function planHomeCard(me) {
  const box = h('div', { class: 'plan-home' });
  if (!me || me.isGuest) return box;
  (async () => {
    let st;
    try { st = await loadToday(me); } catch (e) { return box.replaceChildren(); }
    if (!st.plan) {
      return box.replaceChildren(h('button', { class: 'card plan-cta', type: 'button', onclick: () => go('plan') },
        h('span', { class: 'plan-cta-ico', 'aria-hidden': 'true' }, '📋'),
        h('span', {}, h('b', {}, 'Benim için Planla'),
          h('span', { class: 'muted small' }, 'Günde kaç dakikan var, kaç kelime öğrenmek istiyorsun? Sana günlük çizelge çıkaralım.'))));
    }
    if (st.plan.status === 'done') {
      return box.replaceChildren(h('div', { class: 'card plan-card' },
        h('b', {}, '🏆 Planını tamamladın!'),
        h('button', { class: 'btn small', type: 'button', onclick: () => go('plan') }, 'Yeni plan kur')));
    }
    const draw = () => box.replaceChildren(h('div', { class: 'card plan-card' },
      dayHead(st), dayList(st, me, draw),
      h('div', { class: 'plan-foot' }, h('button', { class: 'btn ghost small', type: 'button', onclick: () => go('plan') }, 'Planın tamamı →'))));
    draw();
  })();
  return box;
}

// ---------------------------------------------------------------- plan sayfası
export async function planScreen() {
  const me = await getProfile();
  if (!me) return go('giris');
  if (me.isGuest) {
    return mount(gameTop('Benim için Planla'), h('div', { class: 'guest-banner' },
      h('span', {}, 'Çalışma planı üyelere özel; planın ve ilerlemen kaydedilir.'),
      h('button', { class: 'btn small', type: 'button', onclick: () => go('kayit') }, 'Üye ol')));
  }
  mount(gameTop('Benim için Planla'), h('div', { class: 'splash' }, h('div', { class: 'logo-mark' }, '📋')));
  let st;
  try { st = await loadToday(me); } catch (e) { return mount(gameTop('Benim için Planla'), message('error', trError(e))); }
  if (!st.plan || st.plan.status === 'done') return planForm(me, null, st.plan?.status === 'done');
  showPlan(me, st);
}

function showPlan(me, st) {
  const { plan, D, today } = st;
  const c = planCounts(plan, D);
  const total = c.learned + c.known;
  const remaining = Math.max(0, plan.target_words - total);
  // Bugünün yeni kelimeleri bittiyse kalanlar yarından başlar
  const newDone = st.day.items.some((i) => i.kind === 'new' && st.day.done[i.id]) || st.day.kind === 'makeup';
  const est = calendarFor(Math.ceil(remaining / plan.per_day), plan.makeup_dow, newDone ? addDays(today, 1) : today);
  const streak = streakOf(plan, today);

  const todayBox = h('div', { class: 'card plan-card' });
  const drawToday = () => todayBox.replaceChildren(dayHead(st), dayList(st, me, drawToday));
  drawToday();

  // Bu hafta: Pazartesi → Pazar
  const monday = addDays(today, -((dowOf(today) + 6) % 7));
  const map = new Map(plan.days.map((d) => [d.day, d]));
  const startDay = trDay(new Date(plan.created_at));
  const week = h('div', { class: 'plan-week' }, DOW_ORDER.map((dw, i) => {
    const d = addDays(monday, i);
    const r = map.get(d);
    const req = r ? r.items.filter((x) => !x.optional) : [];
    const n = r ? req.filter((x) => r.done[x.id]).length : 0;
    const mk = dw === plan.makeup_dow;
    const [cls, sym, text] = d > today ? ['future', mk ? '🔁' : '·', 'Sonra']
      : d < startDay ? ['before', '–', 'Plan öncesi']
        : r?.completed_at ? ['ok', '✓', 'Tamam']
          : r && n ? ['part', '◐', `${n}/${req.length}`]
            : d === today ? ['now', '…', 'Bugün']
              : mk ? ['skip', '🔁', 'Telafi'] : ['miss', '✗', 'Çalışılmadı'];
    return h('div', { class: 'plan-wd ' + cls + (d === today ? ' today' : ''), title: `${fmtDate(d)} · ${text}` },
      h('span', { class: 'muted small' }, DOW_SHORT[dw]), h('b', {}, sym));
  }));

  const groups = h('div', { class: 'plan-groups' }, plan.groups.map((g) => {
    const all = (D.byCat.get(g.id) || []).length;
    const l = D.left(g.id);
    return h('div', { class: 'plan-grp' + (l ? '' : ' done') },
      h('span', {}, l ? '📂' : '✅', ' ', g.name),
      h('span', { class: 'muted small' }, l ? `${l} yeni kelime kaldı` : 'bitti'),
      h('div', { class: 'cat-meter' }, h('div', { class: 'cat-fill', style: `width:${all ? ((all - l) / all) * 100 : 0}%` })));
  }));

  const del = h('button', { class: 'btn ghost small danger-text', type: 'button' }, '🗑 Planı sil');
  del.addEventListener('click', async () => {
    if (!(await confirmBox('Plan silinsin mi? Çizelge ve tikler silinir; kazandığın ⭐ puanlar kalır. Sonra yeni bir plan kurabilirsin.', 'Sil'))) return;
    busy(del, async () => {
      try { await rpc('plan_delete'); toast('Plan silindi.'); planForm(me, null); }
      catch (e) { toast(trError(e), 4000); }
    });
  });

  mount(
    gameTop('Benim için Planla'),
    h('div', { class: 'plan-sum card' },
      h('div', { class: 'plan-stats' },
        stat(fmt(plan.per_day), 'yeni kelime / gün'),
        stat(`${fmt(total)} / ${fmt(plan.target_words)}`, 'hedef kelime'),
        stat(streak ? `🔥 ${streak}` : '0', 'gün seri'),
        stat(remaining ? fmtDate(est.end) : '🎉', 'tahmini bitiş')),
      h('p', { class: 'muted small' },
        `${TEMPO[plan.tempo].label} tempo · günde ${plan.minutes} dk · telafi günü ${DOW[plan.makeup_dow]}. `,
        `Planda öğrendiğin: ${fmt(c.learned)} kelime`, c.known ? ` · 🚫 zaten bildiğin: ${fmt(c.known)} kelime (ayrı tutulur, puan vermez)` : '', '.')),
    todayBox,
    h('h3', { class: 'howto-h' }, '🗓️ Bu hafta'),
    week,
    h('p', { class: 'muted small' }, 'Yeni kelimeler sırayla gruplardan gelir; grup biterse günün eksiği sıradaki gruptan tamamlanır. Tekrar listesi bütün eski kelimelerinden seçilir: en çok yanlış yaptıkların ve 1 haftadır sorulmayanlar önce. Maddeler oynadıkça kendiliğinden işaretlenir; hepsini yapmak zorunda değilsin. Hiç çalışmadığın gün planı bir gün uzatır; yarım kalanlar telafi gününe aktarılır. Günün bütün zorunlu maddeleri bitince +15 ⭐, bir grup bitince +30 ⭐, plan bitince +100 ⭐.'),
    h('h3', { class: 'howto-h' }, '📂 Gruplar'),
    groups,
    h('div', { class: 'menu-actions' },
      h('button', { class: 'btn secondary', type: 'button', onclick: () => planForm(me, plan) }, '⚙️ Planı değiştir'),
      del),
  );
}

const stat = (v, l) => h('div', { class: 'plan-stat' }, h('b', {}, v), h('span', { class: 'muted small' }, l));

function confirmBox(text, okLabel) {
  return new Promise((resolve) => {
    const close = (v) => { bg.remove(); resolve(v); };
    const bg = h('div', { class: 'modal-bg', onclick: (e) => e.target === bg && close(false) },
      h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' },
        h('p', {}, text),
        h('div', { class: 'modal-actions' },
          h('button', { class: 'btn secondary small', type: 'button', onclick: () => close(false) }, 'Vazgeç'),
          h('button', { class: 'btn danger small', type: 'button', onclick: () => close(true) }, okLabel))));
    document.body.append(bg);
  });
}

// ---------------------------------------------------------------- plan kur / değiştir
async function planForm(me, plan, justFinished = false) {
  mount(gameTop('Benim için Planla'), h('div', { class: 'splash' }, h('div', { class: 'logo-mark' }, '📋')));
  let D;
  try { D = await loadData(me); } catch (e) { return mount(gameTop('Benim için Planla'), message('error', trError(e))); }
  const today = trDay();
  const done = plan ? planCounts(plan, D) : { learned: 0, known: 0 };
  const already = done.learned + done.known;
  const elapsed = plan ? Math.round((dayStart(today) - dayStart(trDay(new Date(plan.created_at)))) / 86400000) : 0;

  const cfg = plan
    ? { minutes: plan.minutes, tempo: plan.tempo, goal_type: plan.goal_type, goal: plan.goal, makeup_dow: plan.makeup_dow }
    : { minutes: 30, tempo: 'orta', goal_type: 'words', goal: 800, makeup_dow: 0 };

  const minInput = h('input', { type: 'number', class: 'count-input', min: 5, max: 240, step: 5, inputmode: 'numeric', value: cfg.minutes, 'aria-label': 'Günlük dakika' });
  const minChips = chips([10, 15, 20, 30, 45, 60].map((n) => [n, `${n} dk`]), cfg.minutes, { onChange: (v) => { cfg.minutes = v; minInput.value = v; calc(); } });
  minInput.addEventListener('input', () => { const n = Math.round(Number(minInput.value)); if (n >= 5 && n <= 240) { cfg.minutes = n; minChips.set(n); calc(); } });

  const goalInput = h('input', { type: 'number', class: 'count-input', min: 1, max: 20000, inputmode: 'numeric', value: cfg.goal, 'aria-label': 'Hedef' });
  const goalUnit = h('span', { class: 'muted' });
  const goalChips = chips([['words', 'Kaç kelime öğrenmek istiyorum'], ['days', 'Kaç gün çalışabilirim']], cfg.goal_type, {
    onChange: (v) => { cfg.goal_type = v; cfg.goal = v === 'words' ? 800 : 60; goalInput.value = cfg.goal; calc(); },
  });
  goalInput.addEventListener('input', () => { const n = Math.round(Number(goalInput.value)); if (n >= 1) { cfg.goal = Math.min(n, 20000); calc(); } });

  const tempoHint = h('div', { class: 'muted small' });
  const tempoChips = chips(Object.entries(TEMPO).map(([k, t]) => [k, t.label]), cfg.tempo, { onChange: (v) => { cfg.tempo = v; calc(); } });
  const dowChips = chips(DOW_ORDER.map((d) => [d, DOW[d]]), cfg.makeup_dow, { onChange: (v) => { cfg.makeup_dow = v; calc(); } });

  const summary = h('div', { class: 'plan-preview card' });
  const save = h('button', { class: 'btn', type: 'button' }, plan ? 'Değişiklikleri kaydet' : '📋 Planımı oluştur');
  let result = null;

  function calc() {
    tempoHint.textContent = TEMPO[cfg.tempo].hint;
    goalUnit.textContent = cfg.goal_type === 'words' ? 'kelime' : 'gün';
    const perDay = perDayOf(cfg.minutes, cfg.tempo);
    // Hedef kelime: "kelime" seçildiyse doğrudan; "gün" seçildiyse günlere sığan kelime
    let target, study, cal;
    if (cfg.goal_type === 'words') {
      target = cfg.goal;
    } else {
      const daysLeft = Math.max(1, cfg.goal - elapsed);
      target = already + studyDaysIn(daysLeft, cfg.makeup_dow, today) * perDay;
    }
    const need = Math.max(0, target - already);
    const pg = pickGroups(D, need, plan ? plan.groups : []);
    const short = pg.sum < need;
    if (short) target = already + pg.sum;
    study = Math.ceil(Math.max(0, target - already) / perDay);
    cal = calendarFor(study, cfg.makeup_dow, today);
    result = { minutes: cfg.minutes, tempo: cfg.tempo, goal_type: cfg.goal_type, goal: cfg.goal, per_day: perDay,
      target_words: Math.max(1, target), makeup_dow: cfg.makeup_dow, groups: pg.groups.map(({ id, name, n }) => ({ id, name, n })) };
    const newGroups = pg.groups.filter((g) => D.left(g.id) > 0);
    summary.replaceChildren(...[
      h('div', { class: 'plan-stats' },
        stat(fmt(perDay), 'yeni kelime / gün'),
        stat(fmt(target), plan ? 'toplam hedef kelime' : 'kelime'),
        stat(fmt(study), 'çalışma günü'),
        stat(study ? fmtDate(cal.end) : '–', 'tahmini bitiş')),
      h('p', { class: 'small' },
        study ? `${fmt(study)} çalışma günü + ${fmt(cal.days - study)} telafi günü = ${fmt(cal.days)} gün. ` : '',
        newGroups.length ? `Gruplar: ${newGroups[0].name}${newGroups.length > 1 ? ' → ' + newGroups[newGroups.length - 1].name : ''} (${newGroups.length} grup, 80'erli).` : ''),
      plan && already ? h('p', { class: 'muted small' }, `Bu planda şimdiye kadar ${fmt(already)} kelime (öğrendiğin + 🚫 zaten bildiğin).`) : null,
      short ? h('p', { class: 'msg info' }, `Sana sorulmamış ${fmt(pg.sum)} yeni kelime kaldı; hedef buna göre ${fmt(target)} kelimeye ayarlandı.`) : null,
      !need && !short ? h('p', { class: 'msg info' }, 'Bu hedefe zaten ulaşmışsın. Daha büyük bir hedef seç.') : null,
    ].filter(Boolean));
    save.disabled = !need || !result.groups.length;
  }

  save.addEventListener('click', () => busy(save, async () => {
    try {
      await rpc('plan_save', { p: result });
      toast(plan ? 'Plan güncellendi.' : 'Planın hazır! Bugünkü maddelerle başla.');
      planScreen();
    } catch (e) { toast(trError(e), 4000); }
  }));

  mount(
    gameTop('Benim için Planla'),
    justFinished && h('div', { class: 'msg ok' }, '🏆 Önceki planını tamamladın! Yeni bir plan kurabilirsin.'),
    h('p', { class: 'muted' }, plan
      ? 'Ayarları değiştirince kalan günler yeniden hesaplanır; yaptıkların ve tiklerin korunur.'
      : 'Üç soruya cevap ver; sana her gün ne yapacağını gösteren bir çizelge hazırlayalım. Kelimeler 80’erli gruplar hâlinde, sırayla çalışılır.'),
    h('div', { class: 'card setup' },
      section('Günde kaç dakika ayırabilirsin?', h('div', { class: 'plan-row' }, minChips, minInput)),
      section('Hedefin', h('div', {}, goalChips, h('div', { class: 'plan-row' }, goalInput, goalUnit)),
        'Birini söyle, diğerini biz hesaplayalım.'),
      section('Tempo', h('div', {}, tempoChips, tempoHint)),
      section('Telafi günü', dowChips, 'Bu gün yeni kelime gelmez; haftanın yapamadıklarını, tekrar ve haftalık denemeyi yaparsın.')),
    summary,
    save,
    plan && h('button', { class: 'btn ghost', type: 'button', onclick: () => planScreen() }, 'Vazgeç'),
  );
  calc();
}
