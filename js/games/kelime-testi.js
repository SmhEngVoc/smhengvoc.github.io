// Oyun 1: Kelime Testi — kart aşaması + her kelime en az 3, en fazla 10 kez; eşik değeri
import { h, mount } from '../ui.js';
import { go } from '../app.js';
import { getProfile } from '../sb.js';
import { speak, speakBtn, speechSettings, stopSpeaking } from '../speech.js';
import {
  setupScreen, buildQuestion, questionView, resultView, recordAnswer,
  startSession, endSession, useGuestPlay, fmtTime, gameTop, wordDetails, TYPES, autosave, deleteSave, loadResume, byIds,
} from '../game.js';
import { feedStudy } from '../feed.js';

const MIN_ASK = 3;
const MAX_ASK = 10;

const GAME = {
  id: 'kelime_testi',
  title: 'Kelime Testi',
  icon: '📝',
  desc: 'Önce kartlarla çalış, sonra test et. Her kelime en az 3 kez sorulur; eşik seçersen o orana ulaşana kadar devam eder.',
  fields: ['type', 'levels', 'cats', 'age', 'count', 'choices', 'threshold', 'cards'],
  countLabel: 'Kelime sayısı',
};

export async function kelimeTestiScreen(p) {
  const me = await getProfile();
  if (!me) return go('giris');
  if (p?.resume) {
    const r = await loadResume(me, GAME.id, () => kelimeTestiScreen());
    if (!r) return;
    const { st, data } = r;
    if (st.phase === 'cards') {
      const words = byIds(data.words, st.ids);
      return cardPhase(st.cfg, words, () => test(st.cfg, words, data, me), me, Math.min(st.i, words.length - 1), data);
    }
    const m = new Map(data.words.map((w) => [w.id, w]));
    const rows = st.ids.map((id, k) => ({ w: m.get(id), ...st.st[k] })).filter((x) => x.w);
    return test(st.cfg, rows.map((x) => x.w), data, me, { ...st, rows });
  }
  setupScreen({ ...GAME, onStart: (cfg, words, data) => start(cfg, words, data, me) }, me);
}

function start(cfg, words, data, me) {
  if (cfg.cards) cardPhase(cfg, words, () => test(cfg, words, data, me), me, 0, data);
  else test(cfg, words, data, me);
}

// ---------------------------------------------------------------- kart aşaması
// Kartın üst yüzü test türünün "soru" tarafını gösterir; dokununca tüm bilgiler açılır
function frontOf(w, type) {
  switch (type) {
    case 'tr_en': return { text: w.tr.join('\n'), lang: 'tr' };
    case 'desc_en': return { text: w.description, lang: 'en' };
    default: return { text: w.en, lang: 'en' };
  }
}

function cardPhase(cfg, words, onDone, me, from = 0, data = null) {
  // Akış biçimi: kartlar alt alta, kaydırarak
  if (cfg.cards === 'akis') {
    const save = (i) => autosave(me, GAME, `Kart ${i + 1} / ${words.length}`, { phase: 'cards', cfg, ids: words.map((x) => x.id), i });
    save(from);
    return feedStudy({ title: GAME.title, words, cats: new Map((data?.cats || []).map((c) => [c.id, c.name])), me, from, onIndex: save,
      onDone: () => { stopSpeaking(); onDone(); } });
  }
  let i = from;
  const show = () => {
    const w = words[i];
    autosave(me, GAME, `Kart ${i + 1} / ${words.length}`, { phase: 'cards', cfg, ids: words.map((x) => x.id), i });
    const front = frontOf(w, cfg.type);
    const back = h('div', { class: 'card-back', hidden: true }, wordDetails(w));
    const hint = h('div', { class: 'card-hint' }, 'Karşılığını görmek için dokun');
    const card = h('div', {
      class: 'flash card', role: 'button', tabindex: '0',
      onclick: () => { back.hidden = !back.hidden; hint.hidden = !back.hidden; },
      onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); card.click(); } },
    },
      h('div', { class: 'card-front' },
        h('div', { class: 'card-word' + (front.text.length > 40 ? ' long' : '') },
          front.text.split('\n').map((t) => h('div', {}, t))),
        speakBtn(front.text.replace(/\n/g, ', '), front.lang, 'big')),
      hint,
      back);

    const last = i === words.length - 1;
    mount(
      gameTop(GAME.title),
      h('div', { class: 'progress-text' }, `Kart ${i + 1} / ${words.length}`),
      card,
      h('div', { class: 'card-nav' },
        h('button', { class: 'btn secondary small', type: 'button', disabled: i === 0, onclick: () => { i--; show(); } }, '‹ Geri'),
        h('button', { class: 'btn small', type: 'button', onclick: () => (last ? done() : (i++, show())) }, last ? 'Teste başla' : 'İleri ›')),
      h('button', { class: 'btn ghost', type: 'button', onclick: done }, 'Kart aşamasını geç →'),
    );
    if (speechSettings.auto) speak(front.text.replace(/\n/g, ', '), front.lang);
  };
  const done = () => { stopSpeaking(); onDone(); };
  show();
}

// ---------------------------------------------------------------- test
async function test(cfg, words, data, me, rs = null) {
  const session = await startSession(me, GAME.id);
  const t0 = Date.now() - (rs?.elapsed || 0);
  const th = (cfg.threshold || 0) / 100;
  const st = rs?.rows.map((x) => ({ w: x.w, asked: x.asked, correct: x.correct })) || words.map((w) => ({ w, asked: 0, correct: 0 }));
  let last = null, qNo = rs?.qNo || 0, totalCorrect = rs?.totalCorrect || 0;
  const save = () => autosave(me, GAME, `Soru ${qNo} · ${st.filter((x) => isDone(x)).length} / ${st.length} kelime tamam`, {
    phase: 'test', cfg, ids: st.map((x) => x.w.id), st: st.map((x) => ({ asked: x.asked, correct: x.correct })),
    qNo, totalCorrect, elapsed: Date.now() - t0,
  });

  const ratio = (s) => (s.asked ? s.correct / s.asked : 0);
  const isDone = (s) => s.asked >= MAX_ASK || (s.asked >= MIN_ASK && (!th || ratio(s) >= th));
  const struggled = (s) => s.asked >= MAX_ASK && th && ratio(s) < th;

  const finish = () => {
    endSession(session);
    deleteSave(me, GAME.id);
    const hard = st.filter(struggled);
    const total = st.reduce((a, s) => a + s.asked, 0);
    const pct = total ? Math.round((totalCorrect / total) * 100) : 0;
    resultView({
      title: GAME.title,
      award: { me, game: GAME.id, total, correct: totalCorrect },
      stats: {
        emoji: hard.length ? '💪' : '🏆',
        headline: hard.length ? 'Test bitti! Birkaç kelime daha çalışmak istiyor.' : 'Tebrikler, tüm kelimeleri tamamladın!',
        items: [['Kelime', st.length], ['Soru', total], ['Doğru', totalCorrect, 'ok'], ['Yanlış', total - totalCorrect, 'bad'],
          ['Başarı', '%' + pct], ['Süre', fmtTime(Date.now() - t0)]],
      },
      extra: h('div', { class: 'card word-scores' },
        h('h3', {}, 'Kelime bazında'),
        [...st].sort((a, b) => ratio(a) - ratio(b)).map((s) => h('div', { class: 'score-row' + (struggled(s) ? ' bad' : '') },
          h('span', {}, h('b', {}, s.w.en), h('span', { class: 'muted' }, ' · ' + s.w.tr.join(', '))),
          h('span', { class: 'score' }, `${s.correct}/${s.asked}`)))),
      wrongItems: hard.map((s) => ({ word: s.w, note: `%${Math.round(ratio(s) * 100)}` })),
      wrongTitle: 'Zorlandığın kelimeler',
      actions: [
        hard.length ? h('button', {
          class: 'btn', type: 'button',
          onclick: async () => { if (await useGuestPlay(me, GAME.id)) start(cfg, hard.map((s) => s.w), data, me); },
        }, `Zorlandıklarını tekrar çalış (${hard.length})`) : null,
        h('button', { class: 'btn secondary', type: 'button', onclick: () => kelimeTestiScreen() }, 'Yeni test'),
        h('button', { class: 'btn ghost', type: 'button', onclick: () => go('menu') }, 'Menüye dön'),
      ],
    });
  };

  const next = () => {
    const active = st.filter((s) => !isDone(s));
    if (!active.length) return finish();
    // Aynı kelime arka arkaya gelmesin; en az sorulanlara öncelik ver
    let cands = active.length > 1 ? active.filter((s) => s !== last) : active;
    const minAsked = Math.min(...cands.map((s) => s.asked));
    cands = cands.filter((s) => s.asked === minAsked);
    const s = cands[Math.floor(Math.random() * cands.length)];
    last = s; qNo++;
    const q = buildQuestion(s.w, cfg.type, cfg.choices, words, data.words);
    const doneCount = st.length - active.length;
    questionView({
      title: GAME.title,
      progress: `Soru ${qNo} · Tamamlanan kelime ${doneCount} / ${st.length}` + (th ? ` · Eşik %${cfg.threshold}` : ''),
      q,
      timerStart: t0,
      onAnswer: (ok) => {
        s.asked++; if (ok) { s.correct++; totalCorrect++; }
        recordAnswer(me, s.w.id, GAME.id, ok);
        save();
      },
      onNext: next,
      onQuit: () => { endSession(session); go('menu'); },
    });
  };
  next();
}
