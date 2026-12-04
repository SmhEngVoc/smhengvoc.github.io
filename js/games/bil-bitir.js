// Oyun 2: Bil Bitir — 13 kelimelik desteyi eşleştirerek bitir
import { h, mount, toast } from '../ui.js';
import { go } from '../app.js';
import { getProfile } from '../sb.js';
import { speak, speakBtn, speechSettings, stopSpeaking } from '../speech.js';
import {
  setupScreen, resultView, recordAnswer, startSession, endSession, eligibleWords,
  fmtTime, clock, shuffle, key, conflicts, confirmQuit, autosave, deleteSave, loadResume, byIds,
} from '../game.js';
import { gameNow, setFeedbackContext } from '../feedback.js';
import { pushPrev } from '../prevq.js';

const START = 13;      // başlangıç destesi
const CAP = 32;        // rahat modda deste sınırı
const WRONG_ADD = 2;   // yanlış cevapta eklenen kelime
const HINT_ADD = 3;    // ipucunda eklenen kelime
const HINT_MS = 2200;  // ipucunun ekranda kalma süresi
const pick = (a) => a[Math.floor(Math.random() * a.length)];

const GAME = {
  id: 'bil_bitir',
  title: 'Bil Bitir',
  icon: '🃏',
  desc: 'Üstteki kelimenin karşılığını alttaki kartlardan bul. Doğru bilince kart gider; yanlışta 2, ipucunda 3 kelime eklenir. Desteyi bitir!',
  fields: ['mode', 'type', 'levels', 'cats', 'age'],
  types: ['tr_en', 'en_tr', 'desc_en'],
};

export async function bilBitirScreen(p) {
  const me = await getProfile();
  if (!me) return go('giris');
  if (p?.resume) {
    const r = await loadResume(me, GAME.id, () => bilBitirScreen());
    if (!r) return;
    return play(r.st.cfg, byIds(r.data.words, r.st.reserveIds), r.data, me, r.st);
  }
  setupScreen({ ...GAME, onStart: (cfg, words, data) => play(cfg, words, data, me) }, me);
}

// Kelimenin bu oyundaki soru ve kart metni (oyun boyunca sabit)
function makeEntry(w, type) {
  if (type === 'en_tr') return { w, prompt: w.en, promptLang: 'en', answer: pick(w.tr), answerLang: 'tr' };
  if (type === 'tr_en') return { w, prompt: pick(w.tr), promptLang: 'tr', answer: w.en, answerLang: 'en' };
  return { w, prompt: w.description, promptLang: 'en', answer: w.en, answerLang: 'en' };
}

async function play(cfg, words, data, me, rs = null) {
  const session = await startSession(me, GAME.id);
  const t0 = gameNow() - (rs?.used || 0);
  const timed = cfg.mode === '5dk';
  const end = t0 + 5 * 60 * 1000;

  // Yedek kelimeler: önce aynı filtreler, yetmezse diğer seviyeler,
  // o da yetmezse bu oyunda doğru bilinip desteden çıkan kelimeler geri gelir
  const reserve = [...words];
  const solved = rs ? byIds(data.words, rs.solvedIds) : [];
  const usedIds = new Set(rs?.usedIds || []);
  const otherLevels = shuffle(eligibleWords(data, { ...cfg, levels: [] })
    .filter((w) => !words.includes(w) && !usedIds.has(w.id)));
  const byId = new Map(data.words.map((w) => [w.id, w]));
  const deck = (rs?.deck || []).filter((d) => byId.has(d.id)).map((d) => ({ ...d, w: byId.get(d.id) }));

  const add = (n) => {
    let added = 0;
    for (const src of [reserve, otherLevels, solved]) {
      for (let k = 0; k < src.length && added < n; ) {
        const w = src[k];
        const e = makeEntry(w, cfg.type);
        const clash = deck.some((d) => conflicts(d.w, w) || key(d.answer) === key(e.answer));
        if ((src !== solved && usedIds.has(w.id)) || clash) { k++; continue; }
        src.splice(k, 1);
        usedIds.add(w.id);
        deck.push(e);
        added++;
      }
    }
    return added;
  };
  if (!rs) add(START);

  const stats = rs?.stats || { correct: 0, wrong: 0, hints: 0, dropped: 0 };
  const missed = new Map(rs ? byIds(data.words, rs.missedIds).map((w) => [w.id, w]) : []); // kelime id → kelime (en az bir kez bilinemeyen)
  const save = () => {
    if (over || !(stats.correct + stats.wrong + stats.hints)) return;
    autosave(me, GAME, `Destede ${deck.length} kelime · ${stats.correct} bilinen` + (timed ? ` · ${Math.ceil(Math.max(0, end - gameNow()) / 60000)} dk kaldı` : ''), {
      cfg, deck: deck.map(({ w, el, ...d }) => ({ ...d, id: w.id })), reserveIds: reserve.map((w) => w.id),
      solvedIds: solved.map((w) => w.id), usedIds: [...usedIds], stats, missedIds: [...missed.keys()], used: gameNow() - t0,
    });
  };
  let current = null, last = null, over = false, busyUntil = 0, tick;

  const finish = (timeUp) => {
    if (over) return;
    over = true;
    clearInterval(tick);
    stopSpeaking();
    deleteSave(me, GAME.id);
    // Süre bittiğinde destede kalanlar bilinmedi sayılır
    if (timeUp) for (const d of deck) { recordAnswer(me, d.w.id, GAME.id, false); missed.set(d.w.id, d.w); }
    endSession(session);
    const left = timeUp ? deck.length : 0;
    resultView({
      title: GAME.title,
      award: { me, game: GAME.id, total: stats.correct + stats.wrong + left, correct: stats.correct },
      stats: {
        emoji: left ? '⏰' : '🏆',
        headline: left ? `Süre doldu! Destede ${left} kelime kaldı.` : `Desteyi ${fmtTime(gameNow() - t0)} içinde bitirdin!`,
        items: [
          ['Bilinen', stats.correct, 'ok'], ['Yanlış', stats.wrong, 'bad'], ['İpucu', stats.hints],
          ...(left ? [['Kalan', left, 'bad']] : []), ['Süre', fmtTime(Math.min(gameNow(), timed ? end : gameNow()) - t0)],
        ],
      },
      wrongItems: [...missed.values()].map((w) => ({ word: w })),
      wrongTitle: 'Zorlandığın kelimeler',
      actions: [
        h('button', { class: 'btn', type: 'button', onclick: () => bilBitirScreen() }, 'Tekrar oyna'),
        h('button', { class: 'btn ghost', type: 'button', onclick: () => go('menu') }, 'Menüye dön'),
      ],
    });
  };

  // ---- ekran
  const timer = h('span', { class: 'timer' });
  const deckInfo = h('div', { class: 'progress-text' });
  const promptBox = h('div', { class: 'question card bb-prompt' });
  const grid = h('div', { class: 'bb-grid' });
  const hintBtn = h('button', { class: 'btn secondary small', type: 'button' }, `💡 İpucu (+${HINT_ADD})`);

  const updTimer = () => {
    // Kullanıcı başka sayfaya geçtiyse (ör. geri tuşu) sayacı durdur
    if (!timer.isConnected) { clearInterval(tick); over = true; return; }
    if (timed) {
      const leftMs = end - gameNow();
      timer.textContent = '⏳ ' + clock(Math.max(0, leftMs));
      timer.classList.toggle('urgent', leftMs < 30000);
      if (leftMs <= 0) finish(true);
    } else timer.textContent = '⏱ ' + fmtTime(gameNow() - t0);
  };

  const drawDeck = () => {
    const capped = !timed && deck.length >= CAP;
    deckInfo.textContent = `Destede ${deck.length} kelime` + (capped ? ' · Sınıra ulaştın: ipucu kapalı, yanlışta kelime eklenmez' : '');
    hintBtn.disabled = capped || over;
    grid.replaceChildren(...shuffle(deck).map((d) => {
      const b = h('button', { type: 'button', class: 'bb-card' + (d.answer.length > 18 ? ' small' : '') }, d.answer);
      b.addEventListener('click', () => choose(d, b));
      d.el = b;
      return b;
    }));
  };

  const ask = () => {
    if (over) return;
    if (!deck.length) return finish(false);
    save();
    const cands = deck.length > 1 ? deck.filter((d) => d !== last) : deck;
    current = pick(cands);
    last = current;
    promptBox.replaceChildren(
      h('div', { class: 'q-label' }, { en_tr: 'Türkçe karşılığı hangisi?', tr_en: 'İngilizcesi hangisi?', desc_en: 'Bu açıklama hangi kelimenin?' }[cfg.type]),
      h('div', { class: 'q-prompt' + (cfg.type === 'desc_en' ? ' long' : '') }, current.prompt, speakBtn(current.prompt, current.promptLang, 'big')));
    drawDeck();
    // Hata bildirilirse kelime destede kalır, ceza yok, sıradaki soruya geçilir
    const asked = current;
    setFeedbackContext({ word: current.w, el: promptBox, onSent: () => { if (!over && current === asked) ask(); } });
    if (speechSettings.auto) speak(current.prompt, current.promptLang);
  };

  const penalize = (n, label) => {
    if (!timed && deck.length >= CAP) {
      // Rahat modda sınırdayız: kelime bilinmedi sayılıp desteden çıkar
      deck.splice(deck.indexOf(current), 1);
      stats.dropped++;
      toast(`"${current.w.en}" bilinmedi sayıldı ve desteden çıktı.`);
      return;
    }
    const room = timed ? n : Math.min(n, CAP - deck.length);
    const added = add(room);
    if (added) toast(`${label} +${added} kelime eklendi`);
    else toast(`${label} Eklenecek başka kelime kalmadı.`);
  };

  const choose = (d, el) => {
    if (over || Date.now() < busyUntil) return;
    busyUntil = Date.now() + 650;
    pushPrev([promptBox, d === current
      ? h('div', { class: 'prev-note ok' }, '✓ Doğru: ', h('b', {}, d.answer))
      : h('div', { class: 'prev-note bad' }, '✗ Senin seçimin: ', h('s', {}, d.answer), ' · Doğrusu: ', h('b', {}, current.answer))], { word: current.w });
    if (d === current) {
      stats.correct++;
      recordAnswer(me, d.w.id, GAME.id, true);
      el.classList.add('right');
      setTimeout(() => { deck.splice(deck.indexOf(d), 1); solved.push(d.w); ask(); }, 450);
    } else {
      stats.wrong++;
      missed.set(current.w.id, current.w);
      recordAnswer(me, current.w.id, GAME.id, false);
      el.classList.add('wrong');
      current.el?.classList.add('right');
      busyUntil = Date.now() + 1300;
      setTimeout(() => { penalize(WRONG_ADD, 'Yanlış!'); ask(); }, 1200);
    }
  };

  hintBtn.addEventListener('click', () => {
    if (over || Date.now() < busyUntil || hintBtn.disabled) return;
    busyUntil = Date.now() + HINT_MS + 100;
    stats.hints++;
    missed.set(current.w.id, current.w);
    recordAnswer(me, current.w.id, GAME.id, false);
    current.el?.classList.add('hint');
    promptBox.append(h('div', { class: 'bb-hint' }, 'Cevap: ', h('b', {}, current.answer)));
    pushPrev([promptBox, h('div', { class: 'prev-note' }, '💡 İpucu kullanıldı')], { word: current.w });
    setTimeout(() => { penalize(HINT_ADD, 'İpucu:'); ask(); }, HINT_MS);
  });

  mount(
    h('div', { class: 'game-top' },
      h('button', { class: 'btn ghost small', type: 'button', onclick: async () => {
        if (await confirmQuit()) { over = true; clearInterval(tick); stopSpeaking(); endSession(session); go('menu'); }
      } }, '✕ Çık'),
      h('div', { class: 'game-title' }, GAME.title + (timed ? ' · 5 dk' : '')),
      timer),
    deckInfo,
    promptBox,
    h('div', { class: 'bb-actions' }, hintBtn),
    grid,
  );
  updTimer();
  tick = setInterval(updTimer, 250);
  ask();
}
