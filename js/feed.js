// Kelime Akışı: aşağı kaydırdıkça yeni kelime kartları, arada mini testler.
// Sadece öğrenme amaçlı: hiçbir cevap istatistiğe, ilerlemeye ya da puana yazılmaz.
import { h, mount, toast } from './ui.js';
import { go } from './app.js';
import { sb, getProfile, trError } from './sb.js';
import { loadGameData, buildQuestion, TYPES, shuffle } from './game.js';
import { setFeedbackContext } from './feedback.js';
import { speakBtn } from './speech.js';
import { neverSet, oftenSet, setKind, inKind, openTagSheet } from './lists.js';

const SEEN_KEY = 'mme.feed.seen';
const QUIZ_EVERY = 6;
const BATCH = 10;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function readSeen() { try { return JSON.parse(localStorage.getItem(SEEN_KEY) || '[]'); } catch { return []; } }
function writeSeen(arr) { try { localStorage.setItem(SEEN_KEY, JSON.stringify(arr.slice(-3000))); } catch {} }

// Örnek cümlede kelimeyi (ve ekli hallerini) vurgula
function highlight(sentence, word) {
  const parts = word.split(/\s+/).filter(Boolean).map(esc);
  if (!parts.length) return [sentence];
  const re = new RegExp(`\\b(${parts.join('\\s+')}[a-z]*)`, 'gi');
  const out = [];
  let last = 0, m;
  while ((m = re.exec(sentence))) {
    if (m.index > last) out.push(sentence.slice(last, m.index));
    out.push(h('mark', {}, m[0]));
    last = m.index + m[0].length;
  }
  out.push(sentence.slice(last));
  return out;
}

export async function feedScreen() {
  const me = await getProfile();
  if (!me) return go('giris');
  mount(h('div', { class: 'splash' }, h('div', { class: 'logo-mark' }, '📱')));
  let data;
  try { data = await loadGameData(me); } catch (e) { return mount(h('p', {}, trError(e))); }
  if (!data.words.length) return go('menu');
  const cats = new Map(data.cats.map((c) => [c.id, c.name]));
  const never = neverSet(data.lists) || new Set();
  const often = oftenSet(data.lists) || new Set();

  // ---------------------------------------------------------------- kelime seçimi
  const seenList = readSeen();
  const seenBefore = new Set(seenList);
  const shown = new Set();
  const recent = []; // son gösterilen kelimeler (mini test için)
  let sinceQuiz = 0;

  const nextWords = (n) => {
    let pool = data.words.filter((w) => !never.has(w.id) && !shown.has(w.id));
    if (pool.length < n) { shown.clear(); pool = data.words.filter((w) => !never.has(w.id)); }
    const weight = (w) => (often.has(w.id) ? 3 : 1) * (data.stats.has(w.id) ? 1 : 2.5)
      * (inKind('fav', w.id) ? 1.5 : 1) * (seenBefore.has(w.id) ? 0.3 : 1);
    return pool.map((w) => [w, Math.random() ** (1 / weight(w))]).sort((a, b) => b[1] - a[1]).slice(0, n).map(([w]) => w);
  };

  // ---------------------------------------------------------------- kartlar
  const feed = h('div', { class: 'feed', tabindex: '-1' });
  const cardWord = new WeakMap();

  const starBtn = (w) => {
    const b = h('button', { type: 'button', class: 'fc-act fc-star', 'aria-label': 'Favorilere ekle', title: 'Favoriler (çift dokun)' }, '☆');
    const draw = () => { const on = inKind('fav', w.id); b.textContent = on ? '⭐' : '☆'; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); };
    b.addEventListener('click', (e) => { e.stopPropagation(); toggleFav(w, !inKind('fav', w.id)).then(draw); });
    b.redraw = draw;
    draw();
    return b;
  };
  const toggleFav = async (w, on) => {
    if (me.isGuest) { toast('Favoriler ve listeler üyelere özel.'); return; }
    try { await setKind(me, 'fav', w.id, on); if (on) toast('⭐ Favorilere eklendi'); }
    catch (e) { toast(trError(e), 4000); }
  };

  const wordCard = (w) => {
    const hue = ((w.category_id || 0) * 47 + w.level.charCodeAt(1) * 13) % 360;
    const star = starBtn(w);
    const burst = h('div', { class: 'fc-burst', 'aria-hidden': 'true' }, '⭐');
    const card = h('section', { class: 'feed-card', style: `--fc-hue:${hue}`, 'aria-label': w.en },
      h('div', { class: 'fc-inner' },
        h('div', { class: 'fc-tags' },
          h('span', { class: 'chip soft' }, w.level),
          cats.get(w.category_id) ? h('span', { class: 'chip soft' }, cats.get(w.category_id)) : null,
          (w.types || []).length ? h('span', { class: 'fc-types' }, w.types.join(', ')) : null),
        h('h2', { class: 'fc-word' }, w.en, speakBtn(w.en, 'en', 'fc-say')),
        h('div', { class: 'fc-tr' }, (w.tr || []).join(' · ')),
        w.description ? h('p', { class: 'fc-desc' }, w.description) : null,
        (w.examples || []).length ? h('div', { class: 'fc-ex' }, w.examples.slice(0, 2).map((x) =>
          h('p', {}, h('span', {}, ...highlight(x, w.en)), speakBtn(x, 'en', 'fc-say small')))) : null,
        (w.synonyms || []).length ? h('div', { class: 'fc-syn' }, h('span', { class: 'muted small' }, 'Eş anlamlılar: '),
          w.synonyms.map((s) => h('span', { class: 'chip soft' }, s))) : null),
      h('div', { class: 'fc-side' },
        star,
        h('button', { type: 'button', class: 'fc-act', 'aria-label': 'Listeye ekle', title: 'Listeye ekle', onclick: (e) => {
          e.stopPropagation();
          if (me.isGuest) return toast('Favoriler ve listeler üyelere özel.');
          openTagSheet(w);
        } }, '🏷️')),
      burst);
    // Çift dokunma → favori
    let lastTap = 0;
    card.addEventListener('pointerup', (e) => {
      if (e.target.closest('button')) return;
      const now = Date.now();
      if (now - lastTap < 320) {
        lastTap = 0;
        if (me.isGuest) return toast('Favoriler ve listeler üyelere özel.');
        burst.classList.remove('go'); void burst.offsetWidth; burst.classList.add('go');
        if (!inKind('fav', w.id)) toggleFav(w, true).then(() => star.redraw());
      } else lastTap = now;
    });
    card.star = star;
    cardWord.set(card, w);
    return card;
  };

  const quizCard = (words) => {
    const w = words[Math.floor(Math.random() * words.length)];
    const types = ['en_tr', 'tr_en', 'desc_en'].filter((t) => TYPES[t].ok(w));
    const q = buildQuestion(w, types[Math.floor(Math.random() * types.length)], 4, words, data.words);
    const label = { en_tr: 'Bu kelimenin Türkçesi hangisi?', tr_en: 'Bu anlamın İngilizcesi hangisi?', desc_en: 'Bu açıklama hangi kelimenin?' }[q.type];
    const note = h('p', { class: 'fc-qnote muted small' }, 'Sadece pratik için; istatistiğine yansımaz.');
    let done = false;
    const opts = q.options.map((o) => h('button', { type: 'button', class: 'fc-opt', onclick: (e) => {
      if (done) return;
      done = true;
      opts.forEach((b, i) => { b.disabled = true; if (q.options[i].correct) b.classList.add('ok'); });
      if (!o.correct) e.currentTarget.classList.add('bad');
      note.textContent = o.correct ? '🎉 Doğru! Aşağı kaydırarak devam et.' : `Doğrusu: ${q.correct}. Aşağı kaydırarak devam et.`;
      note.className = 'fc-qnote ' + (o.correct ? 'ok-text' : 'bad-text');
    } }, o.text));
    const card = h('section', { class: 'feed-card quiz', 'aria-label': 'Mini test' },
      h('div', { class: 'fc-inner' },
        h('div', { class: 'fc-qlabel' }, '🧠 Mini test'),
        h('p', { class: 'muted' }, label),
        h('div', { class: q.type === 'desc_en' ? 'fc-qprompt desc' : 'fc-qprompt' }, q.prompt,
          q.promptLang === 'en' && q.type !== 'desc_en' ? speakBtn(q.prompt, 'en', 'fc-say') : null),
        h('div', { class: 'fc-opts' }, opts),
        note));
    cardWord.set(card, w);
    return card;
  };

  const sentinel = h('div', { class: 'feed-more', 'aria-hidden': 'true' });
  const addBatch = () => {
    for (const w of nextWords(BATCH)) {
      shown.add(w.id);
      feed.insertBefore(wordCard(w), sentinel);
      recent.push(w); if (recent.length > QUIZ_EVERY) recent.shift();
      if (++sinceQuiz >= QUIZ_EVERY && recent.length >= 4) { sinceQuiz = 0; feed.insertBefore(quizCard([...recent]), sentinel); }
    }
  };

  // ---------------------------------------------------------------- ekran
  const timeChip = h('span', { class: 'feed-time', hidden: true });
  const lock = h('div', { class: 'feed-lock', hidden: true },
    h('div', { class: 'card' },
      h('div', { style: 'font-size:40px' }, '⏳'),
      h('h3', {}, 'Bugünlük akış süren doldu'),
      h('p', { class: 'muted' }, 'Misafirler Kelime Akışı\'nı günde 5 dakika kullanabilir. Üye olursan sınırsız kaydırabilir, kelimeleri favorilere ve listelere ekleyebilirsin.'),
      h('div', { class: 'menu-actions' },
        h('button', { class: 'btn', type: 'button', onclick: () => go('kayit') }, 'Üye ol'),
        h('button', { class: 'btn secondary', type: 'button', onclick: () => go('menu') }, 'Menüye dön'))));
  const root = h('div', { class: 'feed-root' },
    h('header', { class: 'feed-top' },
      h('button', { class: 'btn ghost small', type: 'button', onclick: () => go('menu') }, '← Menü'),
      h('b', {}, '📱 Kelime Akışı'),
      timeChip),
    feed, lock);
  feed.append(
    h('section', { class: 'feed-card intro' },
      h('div', { class: 'fc-inner' },
        h('div', { style: 'font-size:56px' }, '📱'),
        h('h2', {}, 'Kelime Akışı'),
        h('p', {}, 'Aşağı kaydırdıkça yeni kelimeler gelir. Arada küçük testler çıkar.'),
        h('ul', { class: 'fc-help' },
          h('li', {}, '👆👆 Çift dokun: favorilere ekle'),
          h('li', {}, '🏷️ Listelerine ekle · 🔊 Sesli dinle'),
          h('li', {}, '🧠 Testler sadece pratik; istatistiğine yansımaz.')),
        h('div', { class: 'fc-down' }, '↓ Kaydır'))),
    sentinel);
  addBatch();
  mount(root);
  document.body.classList.add('feed-on');
  feed.focus({ preventScroll: true });

  // Görünen kart: geri bildirim bağlamı, görüldü kaydı, sonsuz yükleme
  const io = new IntersectionObserver((entries) => {
    for (const en of entries) {
      if (!en.isIntersecting) continue;
      const card = en.target;
      if (card === sentinel) { addBatch(); continue; }
      const w = cardWord.get(card);
      if (!w) continue;
      setFeedbackContext({ word: w, el: card });
      card.star?.redraw();
      if (!card.classList.contains('quiz') && !seenBefore.has(w.id)) { seenBefore.add(w.id); seenList.push(w.id); writeSeen(seenList); }
    }
  }, { root: feed, threshold: 0.6 });
  const watch = () => feed.querySelectorAll('.feed-card:not([data-w])').forEach((c) => { c.dataset.w = '1'; io.observe(c); });
  watch();
  new MutationObserver(watch).observe(feed, { childList: true });
  const moreIo = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) addBatch(); }, { root: feed, rootMargin: '0px 0px 200% 0px' });
  moreIo.observe(sentinel);

  // Klavye: aşağı/yukarı ok, boşluk, Page Up/Down
  const onKey = (e) => {
    if (!root.isConnected || document.querySelector('.modal-bg')) return;
    if (['ArrowDown', 'PageDown', ' '].includes(e.key)) { e.preventDefault(); feed.scrollBy({ top: feed.clientHeight, behavior: 'smooth' }); }
    if (['ArrowUp', 'PageUp'].includes(e.key)) { e.preventDefault(); feed.scrollBy({ top: -feed.clientHeight, behavior: 'smooth' }); }
  };
  document.addEventListener('keydown', onKey);

  // Misafir: günde 5 dakika
  let left = null, lastPing = Date.now(), pinging = false;
  const drawTime = () => {
    if (left == null) return;
    timeChip.hidden = false;
    timeChip.textContent = `⏳ ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    timeChip.classList.toggle('low', left <= 60);
    if (left <= 0) { lock.hidden = false; feed.classList.add('locked'); }
  };
  const ping = async (add) => {
    if (pinging) return;
    pinging = true;
    try {
      const { data: r, error } = await sb.rpc('feed_time', { p_add: add });
      if (!error && r != null) { left = r; drawTime(); }
    } finally { pinging = false; }
  };
  if (me.isGuest) await ping(0);
  const tick = setInterval(() => {
    if (!root.isConnected) {
      clearInterval(tick); io.disconnect(); moreIo.disconnect();
      document.removeEventListener('keydown', onKey);
      document.body.classList.remove('feed-on');
      return;
    }
    const now = Date.now();
    if (document.visibilityState !== 'visible' || (left != null && left <= 0)) { lastPing = now; return; }
    if (left != null) { left = Math.max(0, left - 1); drawTime(); }
    if (me.isGuest && now - lastPing >= 10000) { const add = Math.round((now - lastPing) / 1000); lastPing = now; ping(add); }
  }, 1000);
}
