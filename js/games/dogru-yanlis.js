// Oyun 10: Doğru mu Yanlış mı? — eşleşme doğru mu, hızlı karar ver
import { h, mount } from '../ui.js';
import { go } from '../app.js';
import { getProfile } from '../sb.js';
import { speak, speakBtn, speechSettings, stopSpeaking } from '../speech.js';
import {
  setupScreen, buildQuestion, resultView, recordAnswer, startSession, endSession,
  fmtTime, confirmQuit,
} from '../game.js';
import { setFeedbackContext } from '../feedback.js';

const GAME = {
  id: 'dogru_yanlis',
  title: 'Doğru mu Yanlış mı?',
  icon: '✅',
  desc: 'Ekrandaki eşleşme doğru mu? Hızlıca ✓ ya da ✗ seç. Her kelime bir kez sorulur.',
  fields: ['type', 'levels', 'cats', 'age', 'count'],
};

export async function dogruYanlisScreen() {
  const me = await getProfile();
  if (!me) return go('giris');
  setupScreen({ ...GAME, onStart: (cfg, words, data) => play(cfg, words, data, me) }, me);
}

async function play(cfg, words, data, me) {
  const session = await startSession(me, GAME.id);
  const t0 = Date.now();
  let i = 0, correct = 0, skipped = 0;
  const wrong = [];
  // Eşleşmelerin yaklaşık yarısı doğru olsun
  const truth = words.map((_, k) => k % 2 === 0).sort(() => Math.random() - 0.5);

  const finish = () => {
    endSession(session);
    const pct = Math.round((correct / Math.max(1, words.length - skipped)) * 100); // hata bildirilenler sayılmaz
    resultView({
      title: GAME.title,
      stats: {
        emoji: pct >= 80 ? '🏆' : pct >= 50 ? '👏' : '💪',
        headline: pct >= 80 ? 'Çok hızlısın!' : pct >= 50 ? 'Güzel gidiyor!' : 'Pratik yaptıkça gelişeceksin!',
        items: [['Doğru', correct, 'ok'], ['Yanlış', wrong.length, 'bad'], ['Başarı', '%' + pct], ['Süre', fmtTime(Date.now() - t0)]],
      },
      wrongItems: wrong.map((w) => ({ word: w })),
      actions: [
        h('button', { class: 'btn', type: 'button', onclick: () => dogruYanlisScreen() }, 'Tekrar oyna'),
        h('button', { class: 'btn ghost', type: 'button', onclick: () => go('menu') }, 'Menüye dön'),
      ],
    });
  };

  const next = () => {
    if (i >= words.length) return finish();
    const w = words[i];
    let isTrue = truth[i];
    i++;
    const q = buildQuestion(w, cfg.type, 2, words, data.words);
    const wrongOpt = q.options.find((o) => !o.correct);
    if (!wrongOpt) isTrue = true; // yanlış eşleşme üretilemediyse doğru eşleşme göster
    const shown = isTrue ? q.correct : wrongOpt.text;

    let answered = false;
    const feedback = h('div', { class: 'tf-feedback' });
    const answer = (saysTrue) => {
      if (answered) return;
      answered = true;
      const ok = saysTrue === isTrue;
      if (ok) correct++; else wrong.push(w);
      recordAnswer(me, w.id, GAME.id, ok);
      yes.disabled = no.disabled = true;
      (saysTrue ? yes : no).classList.add(ok ? 'right' : 'wrong');
      pair.classList.add(isTrue ? 'is-true' : 'is-false');
      feedback.replaceChildren(
        h('b', {}, ok ? 'Doğru!' : 'Yanlış!'), ' ',
        isTrue ? 'Bu eşleşme doğruydu.' : h('span', {}, 'Doğrusu: ', h('b', {}, q.correct)));
      setTimeout(next, ok ? 800 : 1800);
    };
    const yes = h('button', { type: 'button', class: 'tf-btn yes', onclick: () => answer(true) }, '✓', h('small', {}, 'Doğru'));
    const no = h('button', { type: 'button', class: 'tf-btn no', onclick: () => answer(false) }, '✗', h('small', {}, 'Yanlış'));
    const pair = h('div', { class: 'question card tf-pair' },
      h('div', { class: 'tf-top' + (q.type === 'desc_en' ? ' long' : '') }, q.prompt, speakBtn(q.prompt, q.promptLang)),
      h('div', { class: 'tf-eq' }, '='),
      h('div', { class: 'tf-bottom' + (q.type === 'en_desc' ? ' long' : '') }, shown, speakBtn(shown, q.optLang)));

    mount(
      h('div', { class: 'game-top' },
        h('button', { class: 'btn ghost small', type: 'button', onclick: async () => {
          if (await confirmQuit()) { stopSpeaking(); endSession(session); go('menu'); }
        } }, '✕ Çık'),
        h('div', { class: 'game-title' }, GAME.title),
        h('span', { class: 'timer' }, `${i} / ${words.length}`)),
      h('div', { class: 'progress-text' }, `Doğru ${correct} · Yanlış ${wrong.length}`),
      pair,
      h('div', { class: 'tf-buttons' }, no, yes),
      feedback,
    );
    setFeedbackContext({ word: w, el: pair, onSent: () => { if (answered) return; answered = true; skipped++; next(); } });
    if (speechSettings.auto) speak(q.prompt, q.promptLang);
  };
  next();
}
