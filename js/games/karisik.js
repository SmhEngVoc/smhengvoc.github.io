// Oyun 12: Karışık — her soru rastgele: Hızlı Test, Cümle Tamamlama ya da Dinleme
import { h, mount } from '../ui.js';
import { go } from '../app.js';
import { getProfile } from '../sb.js';
import { speak, speechSettings, stopSpeaking } from '../speech.js';
import {
  setupScreen, buildQuestion, questionView, resultView, recordAnswer, startSession, endSession, useGuestPlay,
  fmtTime, confirmQuit, shuffle, loadGameData, autosave, deleteSave, loadResume, byIds,
} from '../game.js';
import { setFeedbackContext } from '../feedback.js';
import { pushPrev } from '../prevq.js';
import { isLetter } from './typing.js';

const GAME = {
  id: 'karisik',
  title: 'Karışık',
  icon: '🎲',
  desc: 'Her soru rastgele bir oyundan gelir: Hızlı Test, Cümle Tamamlama ya da Dinleme. Cevapların istatistiklerine işlenir (cümle soruları hariç).',
  fields: ['type', 'levels', 'cats', 'age', 'count', 'choices'],
};
const KINDS = {
  hizli: ['⚡', 'Hızlı Test'],
  cumle: ['✍️', 'Cümle Tamamlama'],
  dinle: ['🎧', 'Dinleme'],
};
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const norm = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
const canListen = (w) => /^[a-z][a-z '-]*$/i.test(w.en.trim()) && w.en.trim().length <= 20;

export async function karisikScreen(p) {
  const me = await getProfile();
  if (!me) return go('giris');
  if (p?.resume) {
    const r = await loadResume(me, GAME.id, () => karisikScreen(), async (m) => {
      const [data, sent] = await Promise.all([loadGameData(m), loadSentences()]);
      return { ...data, sent };
    });
    if (!r) return;
    const { st, data } = r;
    const wm = new Map(data.words.map((w) => [w.id, w]));
    const sm = new Map(data.sent.sentences.map((s) => [s.id, s]));
    const ok = (x) => (x.k === 'cumle' ? sm.has(x.id) : wm.has(x.id));
    const plan = st.plan.filter(ok);
    const pos = st.plan.slice(0, st.pos).filter(ok).length;
    const wrong = st.wrong.filter(ok).map((x) => ({ ...x, item: x.k === 'cumle' ? sm.get(x.id) : wm.get(x.id) }));
    return play(st.cfg, plan, data, me, { ...st, pos, wrong });
  }
  setupScreen({ ...GAME, onStart: (cfg, words, data) => start(cfg, words, data, me) }, me);
}

async function loadSentences() {
  const { loadData } = await import('./cumle.js');
  try { return await loadData(); } catch { return { sentences: [], pool: {} }; }
}

async function start(cfg, words, data, me) {
  mount(h('div', { class: 'splash' }, h('div', { class: 'logo-mark' }, 'M')));
  const sent = await loadSentences();
  const full = { ...data, sent };
  const { eligibleSentences } = await import('./cumle.js');
  const sentences = shuffle(eligibleSentences(sent.sentences, 'karisik'));
  const listenable = words.filter(canListen);
  const kinds = ['hizli', ...(sentences.length ? ['cumle'] : []), ...('speechSynthesis' in window && listenable.length ? ['dinle'] : [])];

  // Her soru için rastgele tür; kelime soruları seçilen kelimelerden sırayla
  const plan = [];
  const wq = [...words], used = new Set();
  let si = 0;
  for (let n = 0; n < cfg.count && (wq.length || sentences.length); n++) {
    let k = pick(kinds);
    if (k === 'cumle') { if (si < sentences.length) { plan.push({ k, id: sentences[si++].id }); continue; } k = 'hizli'; }
    let w = null;
    if (k === 'dinle') { w = listenable.find((x) => !used.has(x.id)); if (!w) k = 'hizli'; }
    if (k === 'hizli') w = wq.find((x) => !used.has(x.id));
    if (!w) { if (si < sentences.length) plan.push({ k: 'cumle', id: sentences[si++].id }); else break; continue; }
    used.add(w.id);
    plan.push({ k, id: w.id });
  }
  play(cfg, plan, full, me);
}

async function play(cfg, plan, data, me, rs = null) {
  const session = await startSession(me, GAME.id);
  const t0 = Date.now() - (rs?.elapsed || 0);
  const wm = new Map(data.words.map((w) => [w.id, w]));
  const sm = new Map(data.sent.sentences.map((s) => [s.id, s]));
  const testWords = plan.filter((x) => x.k !== 'cumle').map((x) => wm.get(x.id));
  let i = rs?.pos || 0, correct = rs?.correct || 0, over = false;
  const wrong = rs?.wrong || []; // { k, id, item, chosen }
  const save = () => autosave(me, GAME, `Soru ${i} / ${plan.length} · ${correct} doğru`, {
    cfg, plan, pos: i, correct, elapsed: Date.now() - t0,
    wrong: wrong.map(({ k, id, chosen, blanks }) => ({ k, id, chosen: chosen ?? null, blanks: blanks ?? null })),
  });
  const quit = () => { over = true; stopSpeaking(); endSession(session); go('menu'); };
  const progress = (k) => `Soru ${i} / ${plan.length} · ${KINDS[k][0]} ${KINDS[k][1]}`;

  const finish = () => {
    if (over) return;
    over = true;
    endSession(session);
    deleteSave(me, GAME.id);
    const total = Math.max(1, plan.length);
    const pct = Math.round((correct / total) * 100);
    const wordWrong = wrong.filter((x) => x.k !== 'cumle');
    const sentWrong = wrong.filter((x) => x.k === 'cumle');
    resultView({
      title: GAME.title,
      award: { me, game: GAME.id, total: plan.length, correct },
      stats: {
        emoji: pct >= 80 ? '🏆' : pct >= 50 ? '👏' : '💪',
        headline: pct >= 80 ? 'Harika!' : pct >= 50 ? 'Güzel gidiyor!' : 'Pratik yaptıkça gelişeceksin!',
        items: [['Doğru', correct, 'ok'], ['Yanlış', wrong.length, 'bad'], ['Başarı', '%' + pct], ['Süre', fmtTime(Date.now() - t0)]],
      },
      extra: sentWrong.length ? h('div', { class: 'card wrong-list' },
        h('h3', {}, 'Yanlış yaptığın cümleler'),
        sentWrong.map((x) => h('div', { class: 'wrong-item sentence-item' },
          h('div', {}, x.item.sentence, x.chosen ? h('div', { class: 'muted' }, 'Senin cevabın: ', h('s', {}, x.chosen)) : null)))) : null,
      wrongItems: wordWrong.map((x) => ({ word: x.item, note: x.k === 'dinle' ? 'Dinleme' : null })),
      actions: [
        h('button', { class: 'btn', type: 'button', onclick: async () => { if (await useGuestPlay(me, GAME.id)) karisikScreen(); } }, 'Yeni oyun'),
        h('button', { class: 'btn ghost', type: 'button', onclick: () => go('menu') }, 'Menüye dön'),
      ],
    });
  };

  const answered = (ok, x, item, extra = {}) => {
    if (ok) correct++; else wrong.push({ k: x.k, id: x.id, item, ...extra });
    if (x.k !== 'cumle') recordAnswer(me, item.id, GAME.id, ok);
    save();
  };

  const next = async () => {
    if (over) return;
    if (i >= plan.length) return finish();
    const x = plan[i++];

    if (x.k === 'hizli') {
      const w = wm.get(x.id);
      const q = buildQuestion(w, cfg.type, cfg.choices, testWords, data.words);
      return questionView({
        title: GAME.title, progress: progress('hizli'), q, timerStart: t0,
        onAnswer: (ok) => answered(ok, x, w), onNext: next, onSkip: next, onQuit: quit,
      });
    }

    if (x.k === 'cumle') {
      const s = sm.get(x.id);
      const { buildSentenceQuestion, sentenceParts } = await import('./cumle.js');
      const q = buildSentenceQuestion(s, 'karisik', cfg.choices, data.sent.pool);
      if (!q) { plan.splice(--i, 1); return next(); } // bu cümleden soru çıkmadı, atla
      const { node, speakText } = sentenceParts(s, q.blanks, false);
      const KL = { kelime: 'kelime', edat: 'edat', 'bağlaç': 'bağlaç' };
      const PL = { kelime: 'kelimeler', edat: 'edatlar', 'bağlaç': 'bağlaçlar' };
      return questionView({
        title: GAME.title, progress: progress('cumle'),
        label: q.blanks.length > 1 ? `Boşluklara hangi ${PL[q.kind]} gelmeli?` : `Boşluğa hangi ${KL[q.kind]} gelmeli?`,
        q: { type: 'cumle', prompt: s.sentence, promptNode: node, speakText, promptLang: 'en', optLang: 'en', options: q.options },
        timerStart: t0,
        onAnswer: (ok, chosen) => {
          answered(ok, x, s, { chosen });
          node.replaceChildren(...sentenceParts(s, q.blanks, true).node.childNodes);
        },
        onNext: next, onQuit: quit,
      });
    }

    // Dinleme: kelimeyi dinle ve yaz (tek hak)
    const w = wm.get(x.id);
    const text = w.en.trim();
    const chars = [...text];
    let done = false;
    const boxes = h('div', { class: 'letters', 'aria-hidden': 'true' });
    const input = h('input', {
      class: 'type-input', type: 'text', autocomplete: 'off', autocorrect: 'off', autocapitalize: 'off',
      spellcheck: 'false', enterkeyhint: 'done', 'aria-label': 'Duyduğun kelimeyi yaz', maxlength: chars.length + 5, placeholder: 'Duyduğunu yaz',
    });
    const msg = h('div', { class: 'type-msg' });
    const draw = (reveal) => {
      const typed = [...input.value.toLowerCase()].filter(isLetter);
      let t = 0;
      boxes.replaceChildren(...chars.map((ch) => {
        if (!isLetter(ch)) return h('span', { class: 'gap' }, ch === ' ' ? '' : ch);
        const own = typed[t++];
        return h('span', { class: 'box' + (reveal ? ' solved' : own ? ' typed' : '') }, reveal ? ch.toLowerCase() : own || '');
      }));
    };
    input.addEventListener('input', () => draw(false));
    const send = h('button', { class: 'btn', type: 'submit' }, 'Kontrol et');
    const check = () => {
      if (done || !input.value.trim()) return;
      done = true;
      const ok = norm(input.value) === norm(text);
      input.disabled = send.disabled = true;
      input.classList.add(ok ? 'right' : 'wrong');
      msg.className = 'type-msg ' + (ok ? 'ok' : 'bad');
      msg.replaceChildren(ok ? 'Doğru! 🎉' : h('span', {}, 'Doğrusu: ', h('b', {}, text), ` (${w.tr.join(', ')})`));
      draw(true);
      answered(ok, x, w);
      pushPrev([h('div', { class: 'question card' }, h('div', { class: 'q-label' }, 'Dinleme: duyduğun kelimeyi yaz')), boxes, msg], { word: w });
      setTimeout(next, ok ? 900 : 2200);
    };
    const slow = () => { const old = speechSettings.rate; speechSettings.rate = 'slow'; speak(text, 'en'); speechSettings.rate = old; };
    mount(
      h('div', { class: 'game-top' },
        h('button', { class: 'btn ghost small', type: 'button', onclick: async () => { if (await confirmQuit()) quit(); } }, '✕ Çık'),
        h('div', { class: 'game-title' }, GAME.title),
        h('span', { class: 'timer' }, `${i} / ${plan.length}`)),
      h('div', { class: 'progress-text' }, progress('dinle')),
      h('div', { class: 'question card' },
        h('div', { class: 'q-label' }, 'Duyduğun kelimeyi yaz'),
        h('div', { class: 'listen-btns' },
          h('button', { class: 'listen', type: 'button', onclick: () => speak(text, 'en') }, '🔊', h('small', {}, 'Dinle')),
          h('button', { class: 'listen slow', type: 'button', onclick: slow }, '🐢', h('small', {}, 'Yavaş dinle')))),
      boxes,
      h('form', { class: 'type-form', onsubmit: (e) => { e.preventDefault(); check(); } }, input, send),
      msg,
    );
    draw(false);
    setFeedbackContext({ word: w, el: boxes, onSent: () => { if (done || over) return; done = true; next(); } });
    input.focus();
    setTimeout(() => speak(text, 'en'), 300);
  };
  next();
}
