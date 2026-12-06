// Kelime Akışı: aşağı kaydırdıkça yeni kelime kartları, arada mini testler.
// Sadece öğrenme amaçlı: hiçbir cevap istatistiğe, ilerlemeye ya da puana yazılmaz.
import { h, mount, toast } from './ui.js';
import { go } from './app.js';
import { sb, getProfile, trError } from './sb.js';
import { loadGameData, buildQuestion, TYPES, shuffle } from './game.js';
import { setFeedbackContext } from './feedback.js';
import { speakBtn, speakSeq, stopSpeaking } from './speech.js';
import { neverSet, oftenSet, setKind, inKind, openTagSheet, playableLists, LIST_ICON } from './lists.js';
import { gameTop } from './game.js';
import { openLookup } from './lookup.js';

const SEEN_KEY = 'mme.feed.seen';
const MUTE_KEY = 'mme.feed.mute';
let muted = false;
try { muted = localStorage.getItem(MUTE_KEY) === '1'; } catch {}

// Üst çubuktaki ses düğmesi: açıkken her kart görünür olunca baştan sona sesli okunur
function muteBtn(onUnmute) {
  const b = h('button', { type: 'button', class: 'btn ghost small feed-mute' });
  const draw = () => {
    b.textContent = muted ? '🔇' : '🔊';
    b.title = muted ? 'Sesli okuma kapalı (karta dokununca okunur)' : 'Sesli okuma açık';
    b.setAttribute('aria-label', b.title);
    b.setAttribute('aria-pressed', String(!muted));
  };
  b.addEventListener('click', () => {
    muted = !muted;
    try { localStorage.setItem(MUTE_KEY, muted ? '1' : '0'); } catch {}
    draw();
    if (muted) stopSpeaking(); else onUnmute?.();
  });
  draw();
  return b;
}
const autoRead = (card) => { if (!muted) card?.readAll?.(); };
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

// Kelime kartı üreticisi (akış ve Kelime Testi'nin akış biçimli kart aşaması kullanır)
export function makeCards(me, cats) {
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
    const nb = h('button', { type: 'button', class: 'fc-act fc-never', 'aria-label': 'Bir daha sorma', title: 'Bir daha sorma' }, '🚫');
    const neverBadge = h('div', { class: 'fc-never-badge', hidden: true }, '🚫 Bu kelime artık tekli oyunlarda sorulmayacak. ',
      h('button', { type: 'button', class: 'linklike', onclick: (e) => { e.stopPropagation(); setNever(false); } }, 'Geri al'));
    const drawNever = () => {
      const on = inKind('never', w.id);
      nb.classList.toggle('on', on); nb.setAttribute('aria-pressed', String(on));
      card.classList.toggle('nevered', on); neverBadge.hidden = !on;
    };
    const setNever = async (on) => {
      if (me.isGuest) return toast('Favoriler ve listeler üyelere özel.');
      try { await setKind(me, 'never', w.id, on); drawNever(); if (on) toast('🚫 Bir daha sorulmayacak'); }
      catch (e) { toast(trError(e), 4000); }
    };
    nb.addEventListener('click', (e) => { e.stopPropagation(); setNever(!inKind('never', w.id)); });
    nb.redraw = drawNever;
    const burst = h('div', { class: 'fc-burst', 'aria-hidden': 'true' }, '⭐');
    const card = h('section', { class: 'feed-card', style: `--fc-hue:${hue}`, 'aria-label': w.en },
      h('div', { class: 'fc-inner' },
        h('div', { class: 'fc-tags' },
          h('span', { class: 'chip soft' }, w.level),
          cats.get(w.category_id) ? h('span', { class: 'chip soft' }, cats.get(w.category_id)) : null,
          (w.types || []).length ? h('span', { class: 'fc-types' }, w.types.join(', ')) : null),
        neverBadge,
        h('h2', { class: 'fc-word' }, w.en, speakBtn(w.en, 'en', 'fc-say')),
        h('div', { class: 'fc-tr' }, (w.tr || []).join(' · ')),
        w.description ? h('p', { class: 'fc-desc' }, w.description) : null,
        (w.examples || []).length ? h('div', { class: 'fc-ex' }, w.examples.slice(0, 2).map((x) =>
          h('p', {}, h('span', {}, ...highlight(x, w.en)), speakBtn(x, 'en', 'fc-say small')))) : null,
        (w.synonyms || []).length ? h('div', { class: 'fc-syn' }, h('span', { class: 'muted small' }, 'Eş anlamlılar: '),
          w.synonyms.map((s) => h('span', { class: 'chip soft' }, s))) : null),
      h('div', { class: 'fc-side' },
        star,
        nb,
        h('button', { type: 'button', class: 'fc-act', 'aria-label': 'Listeye ekle', title: 'Listeye ekle', onclick: (e) => {
          e.stopPropagation();
          if (me.isGuest) return toast('Favoriler ve listeler üyelere özel.');
          openTagSheet(w);
        } }, '🏷️'),
        h('button', { type: 'button', class: 'fc-act', 'aria-label': 'Webde bak', title: 'Webde bak (sözlük, çeviri)', onclick: (e) => {
          e.stopPropagation();
          openLookup(w);
        } }, '🔎')),
      burst);
    // Sırayla sesli okuma: kelime, Türkçe anlamlar, açıklama, örnek cümleler
    card.readAll = () => speakSeq([[w.en, 'en'], [(w.tr || []).join(', '), 'tr'], [w.description, 'en'],
      ...(w.examples || []).slice(0, 2).map((x) => [x, 'en'])]);
    // Tek dokunma → sesli oku, çift dokunma → favori
    let lastTap = 0, tapTimer = null;
    card.addEventListener('pointerup', (e) => {
      if (e.target.closest('button, a')) return;
      const now = Date.now();
      if (now - lastTap < 320) {
        lastTap = 0; clearTimeout(tapTimer);
        if (me.isGuest) return toast('Favoriler ve listeler üyelere özel.');
        burst.classList.remove('go'); void burst.offsetWidth; burst.classList.add('go');
        if (!inKind('fav', w.id)) toggleFav(w, true).then(() => star.redraw());
      } else {
        lastTap = now;
        clearTimeout(tapTimer);
        tapTimer = setTimeout(() => card.readAll(), 330);
      }
    });
    card.star = star;
    card.never = nb;
    drawNever();
    cardWord.set(card, w);
    return card;
  };
  return { wordCard, cardWord };
}

const MODE_KEY = 'mme.feed.mode';
const MODES = { yeni: '🆕 Yeni kelimeler', eski: '🔁 Eski kelimeler', karisik: '🎲 Karışık' };

// Akış açılınca: yeni / eski / karışık / bir liste + isteğe bağlı kategori filtresi
function chooseMode(me, data) {
  return new Promise((resolve) => {
    document.body.classList.remove('feed-on'); stopSpeaking();
    const never = neverSet(data.lists) || new Set();
    let last = null;
    try { last = JSON.parse(localStorage.getItem(MODE_KEY) || 'null'); } catch {}
    // kelimesi olan kategoriler, kelime sayısına göre değil adına göre sıralı
    const catN = new Map();
    data.words.forEach((w) => { if (w.category_id != null && !never.has(w.id)) catN.set(w.category_id, (catN.get(w.category_id) || 0) + 1); });
    const catList = data.cats.filter((c) => catN.has(c.id)).sort((x, y) => x.name.localeCompare(y.name, 'tr', { numeric: true }));
    const sel = new Set((last?.cats || []).filter((id) => catN.has(id)));
    const ok = (w) => !never.has(w.id) && (!sel.size || sel.has(w.category_id));
    const pick = (m) => { m.cats = [...sel]; try { localStorage.setItem(MODE_KEY, JSON.stringify(m)); } catch {} resolve(m); };
    const box = h('div', { class: 'feed-modes' });
    const draw = () => {
      const counts = {
        yeni: data.words.filter((w) => ok(w) && !data.stats.has(w.id)).length,
        eski: data.words.filter((w) => ok(w) && data.stats.has(w.id)).length,
        karisik: data.words.filter(ok).length,
      };
      const lists = playableLists(data.lists).map((l) => ({ l, n: data.words.filter((w) => l.words.has(w.id) && ok(w)).length })).filter((x) => x.n);
      const opt = (key, label, n, hint) => h('button', {
        type: 'button', class: 'feed-mode' + (last?.mode === key ? ' last' : ''), disabled: !n,
        onclick: () => pick({ mode: key }),
      }, h('b', {}, label), h('span', { class: 'muted small' }, n ? `${n} kelime` + (hint ? ' · ' + hint : '') : 'Bu seçimde kelime yok'));
      box.replaceChildren(...[
        opt('yeni', MODES.yeni, counts.yeni, 'sana hiç sorulmamış'),
        me.isGuest ? null : opt('eski', MODES.eski, counts.eski, 'daha önce sorulmuş'),
        opt('karisik', MODES.karisik, counts.karisik, 'hepsi'),
        lists.length ? h('div', { class: 'feed-lists' },
          h('div', { class: 'muted small' }, '🏷️ Bir listem'),
          lists.map(({ l, n }) => h('button', {
            type: 'button', class: 'feed-mode small' + (last?.list === l.id ? ' last' : ''),
            onclick: () => pick({ mode: 'liste', list: l.id }),
          }, h('b', {}, `${LIST_ICON[l.kind]} ${l.name}`), h('span', { class: 'muted small' }, `${n} kelime`)))) : null,
      ].filter(Boolean));
      catBox.replaceChildren(
        h('button', { type: 'button', class: 'chip-btn' + (sel.size ? '' : ' on'), 'aria-pressed': String(!sel.size), onclick: () => { sel.clear(); draw(); } }, 'Tümü'),
        ...catList.map((c) => h('button', {
          type: 'button', class: 'chip-btn' + (sel.has(c.id) ? ' on' : ''), 'aria-pressed': String(sel.has(c.id)),
          onclick: () => { sel.has(c.id) ? sel.delete(c.id) : sel.add(c.id); draw(); },
        }, c.name, h('span', { class: 'chip-n' }, String(catN.get(c.id))))));
      catHint.textContent = sel.size ? `${sel.size} kategori seçili; aşağıdaki sayılar buna göre.` : 'Birden çok kategori seçebilirsin.';
    };
    const catBox = h('div', { class: 'chips feed-cats' });
    const catHint = h('div', { class: 'muted small' });
    mount(
      gameTop('Kelime Akışı'),
      h('div', { class: 'feed-choose' },
        h('p', { class: 'muted' }, 'Aşağı kaydırdıkça kelimeler gelir, arada küçük testler çıkar. Testler istatistiğine yansımaz. Hangi kelimeler gelsin?'),
        catList.length > 1 ? h('div', { class: 'feed-catsec' }, h('div', { class: 'feed-catlabel' }, '📂 Kategori'), catBox, catHint) : null,
        box,
        h('ul', { class: 'fc-help muted small' },
          h('li', {}, '🔊 Kartlar sırayla sesli okunur; üstteki düğmeyle sessize alabilirsin, sessizken karta dokununca okunur.'),
          h('li', {}, '⭐ Favori · 🚫 Bir daha sorma · 🏷️ Listeye ekle (çift dokunma da favoriye ekler)'))),
    );
    draw();
  });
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
  const mode = await chooseMode(me, data);
  const listWords = mode.mode === 'liste' ? playableLists(data.lists).find((l) => l.id === mode.list)?.words : null;
  const catSel = new Set(mode.cats || []);
  const inMode = (w) => !never.has(w.id) && (!catSel.size || catSel.has(w.category_id)) && (
    mode.mode === 'yeni' ? !data.stats.has(w.id)
      : mode.mode === 'eski' ? data.stats.has(w.id)
        : mode.mode === 'liste' ? !!listWords?.has(w.id) : true);
  const modeLabel = mode.mode === 'liste'
    ? (() => { const l = playableLists(data.lists).find((x) => x.id === mode.list); return l ? `${LIST_ICON[l.kind]} ${l.name}` : 'Liste'; })()
    : MODES[mode.mode];
  const modeText = modeLabel + (catSel.size ? ` · ${catSel.size === 1 ? (cats.get([...catSel][0]) || '1 kategori') : catSel.size + ' kategori'}` : '');

  // ---------------------------------------------------------------- kelime seçimi
  const seenList = readSeen();
  const seenBefore = new Set(seenList);
  const shown = new Set();
  const recent = []; // son gösterilen kelimeler (mini test için)
  let sinceQuiz = 0;

  const nextWords = (n) => {
    let pool = data.words.filter((w) => inMode(w) && !shown.has(w.id));
    if (pool.length < n) { shown.clear(); pool = data.words.filter(inMode); }
    if (!pool.length) return [];
    const weight = (w) => (often.has(w.id) ? 3 : 1) * (data.stats.has(w.id) ? 1 : 2.5)
      * (inKind('fav', w.id) ? 1.5 : 1) * (seenBefore.has(w.id) ? 0.3 : 1);
    return pool.map((w) => [w, Math.random() ** (1 / weight(w))]).sort((a, b) => b[1] - a[1]).slice(0, n).map(([w]) => w);
  };

  // ---------------------------------------------------------------- kartlar
  const feed = h('div', { class: 'feed', tabindex: '-1' });

  const { wordCard, cardWord } = makeCards(me, cats);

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
    card.readAll = () => speakSeq([[q.prompt, q.promptLang]]);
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
  const seenNow = new Set();
  const seenChip = h('span', { class: 'feed-count', title: 'Bu akışta gördüğün kelime sayısı' }, '👁 0');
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
      h('button', { class: 'btn ghost small feed-modebtn', type: 'button', title: 'Kelime seçimini değiştir', onclick: () => feedScreen() }, modeText, ' ▾'),
      seenChip,
      timeChip,
      muteBtn(() => autoRead(current))),
    feed, lock);
  feed.append(
    h('section', { class: 'feed-card intro' },
      h('div', { class: 'fc-inner' },
        h('div', { style: 'font-size:56px' }, '📱'),
        h('h2', {}, modeText),
        h('p', {}, 'Aşağı kaydırdıkça kelimeler gelir. Arada küçük testler çıkar; istatistiğine yansımaz.'),
        h('ul', { class: 'fc-help' },
          h('li', {}, '👆👆 Çift dokun: favorilere ekle'),
          h('li', {}, '🚫 Bir daha sorma · 🏷️ Listeye ekle'),
          h('li', {}, '🔊 Sesli okuma açık/kapalı: üstteki düğme')),
        h('div', { class: 'fc-down' }, '↓ Kaydır'))),
    sentinel);
  addBatch();
  mount(root);
  document.body.classList.add('feed-on');
  feed.focus({ preventScroll: true });

  // Görünen kart: geri bildirim bağlamı, görüldü kaydı, sonsuz yükleme
  let current = null;
  const io = new IntersectionObserver((entries) => {
    for (const en of entries) {
      if (!en.isIntersecting) continue;
      const card = en.target;
      if (card === sentinel) { addBatch(); continue; }
      const w = cardWord.get(card);
      if (!w) { current = null; stopSpeaking(); continue; }
      if (card !== current && !(left != null && left <= 0)) { current = card; autoRead(card); }
      setFeedbackContext({ word: w, el: card });
      card.star?.redraw(); card.never?.redraw();
      if (!card.classList.contains('quiz')) {
        if (!seenNow.has(w.id)) { seenNow.add(w.id); seenChip.textContent = `👁 ${seenNow.size}`; }
        if (!seenBefore.has(w.id)) { seenBefore.add(w.id); seenList.push(w.id); writeSeen(seenList); }
      }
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
    if (left <= 0) { lock.hidden = false; feed.classList.add('locked'); stopSpeaking(); }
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
      clearInterval(tick); io.disconnect(); moreIo.disconnect(); stopSpeaking();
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

// ---------------------------------------------------------------- Kelime Testi: akış biçiminde kart aşaması
// words: çalışılacak kelimeler. onIndex(i): görünen kart değişince (otomatik kayıt için). onDone(): teste geç.
export function feedStudy({ title, words, cats, me, from = 0, onIndex, onDone }) {
  const { wordCard, cardWord } = makeCards(me, cats);
  const feed = h('div', { class: 'feed', tabindex: '-1' });
  const prog = h('span', { class: 'feed-prog' }, `1 / ${words.length}`);
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    document.removeEventListener('keydown', onKey);
    document.body.classList.remove('feed-on');
    stopSpeaking();
    onDone();
  };
  const cards = words.map((w) => wordCard(w));
  const endCard = h('section', { class: 'feed-card intro' },
    h('div', { class: 'fc-inner' },
      h('div', { style: 'font-size:56px' }, '🎯'),
      h('h2', {}, 'Kartlar bitti'),
      h('p', {}, `${words.length} kelimeyi gözden geçirdin. Şimdi test zamanı.`),
      h('button', { class: 'btn', type: 'button', onclick: finish }, 'Teste başla')));
  feed.append(...cards, endCard);
  const root = h('div', { class: 'feed-root' },
    h('header', { class: 'feed-top' },
      h('button', { class: 'btn ghost small', type: 'button', onclick: () => go('menu') }, '← Menü'),
      h('b', {}, title, ' · ', prog),
      muteBtn(() => autoRead(current)),
      h('button', { class: 'btn ghost small', type: 'button', onclick: finish }, 'Geç →')),
    feed);
  mount(root);
  document.body.classList.add('feed-on');
  if (from > 0 && cards[from]) feed.scrollTop = cards[from].offsetTop;
  feed.focus({ preventScroll: true });

  let current = null;
  const io = new IntersectionObserver((entries) => {
    for (const en of entries) {
      if (!en.isIntersecting) continue;
      const i = cards.indexOf(en.target);
      if (i < 0) { prog.textContent = `${words.length} / ${words.length}`; current = null; stopSpeaking(); continue; }
      if (en.target !== current) { current = en.target; autoRead(current); }
      prog.textContent = `${i + 1} / ${words.length}`;
      setFeedbackContext({ word: cardWord.get(en.target), el: en.target });
      en.target.star?.redraw(); en.target.never?.redraw();
      onIndex?.(i);
    }
  }, { root: feed, threshold: 0.6 });
  [...cards, endCard].forEach((c) => io.observe(c));

  const onKey = (e) => {
    if (!root.isConnected) { document.removeEventListener('keydown', onKey); return; }
    if (document.querySelector('.modal-bg')) return;
    if (['ArrowDown', 'PageDown', ' '].includes(e.key) && e.target.tagName !== 'BUTTON') { e.preventDefault(); feed.scrollBy({ top: feed.clientHeight, behavior: 'smooth' }); }
    if (['ArrowUp', 'PageUp'].includes(e.key)) { e.preventDefault(); feed.scrollBy({ top: -feed.clientHeight, behavior: 'smooth' }); }
  };
  document.addEventListener('keydown', onKey);
  const watch = setInterval(() => {
    if (!root.isConnected) { clearInterval(watch); io.disconnect(); document.removeEventListener('keydown', onKey); if (!finished) { document.body.classList.remove('feed-on'); stopSpeaking(); } }
  }, 500);
}
