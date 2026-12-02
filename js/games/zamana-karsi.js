// Oyun 3: Zamana Karşı — seçilen süre boyunca, her kelime bir kez; yanlışın bedeli kaybedilen süre
import { h } from '../ui.js';
import { go } from '../app.js';
import { getProfile } from '../sb.js';
import { stopSpeaking } from '../speech.js';
import {
  setupScreen, buildQuestion, questionView, resultView, recordAnswer,
  startSession, endSession, fmtTime,
} from '../game.js';
import { gameNow } from '../feedback.js';

const GAME = {
  id: 'zamana_karsi',
  title: 'Zamana Karşı',
  icon: '⏱️',
  desc: 'Süre bitmeden olabildiğince çok kelime bil. Her kelime bir kez sorulur, yanlış cevap sana zaman kaybettirir.',
  fields: ['duration', 'type', 'levels', 'cats', 'age', 'choices'],
};

export async function zamanaKarsiScreen() {
  const me = await getProfile();
  if (!me) return go('giris');
  setupScreen({ ...GAME, onStart: (cfg, words, data) => play(cfg, words, data, me) }, me);
}

async function play(cfg, words, data, me) {
  const session = await startSession(me, GAME.id);
  const t0 = gameNow();
  const end = t0 + cfg.duration * 60 * 1000;
  let i = 0, correct = 0, over = false;
  const wrong = [];

  const finish = (timeUp) => {
    if (over) return;
    over = true;
    stopSpeaking();
    endSession(session);
    const answered = correct + wrong.length;
    resultView({
      title: GAME.title,
      stats: {
        emoji: timeUp ? '⏰' : '🏁',
        headline: timeUp ? 'Süre doldu!' : 'Kelimeler bitti, süre dolmadan tamamladın!',
        items: [['Doğru', correct, 'ok'], ['Yanlış', wrong.length, 'bad'],
          ['Cevaplanan', answered], ['Süre', fmtTime(Math.min(gameNow(), end) - t0)]],
      },
      wrongItems: wrong.map((q) => ({ word: q.word })),
      actions: [
        h('button', { class: 'btn', type: 'button', onclick: () => zamanaKarsiScreen() }, 'Tekrar oyna'),
        h('button', { class: 'btn ghost', type: 'button', onclick: () => go('menu') }, 'Menüye dön'),
      ],
    });
  };

  const next = () => {
    if (over) return;
    if (i >= words.length) return finish(false);
    const w = words[i++];
    const q = buildQuestion(w, cfg.type, cfg.choices, words, data.words);
    questionView({
      title: GAME.title,
      progress: `Doğru ${correct} · Yanlış ${wrong.length}`,
      q,
      countdownEnd: end,
      onTimeout: () => finish(true),
      onAnswer: (ok) => {
        if (over) return;
        if (ok) correct++; else wrong.push(q);
        recordAnswer(me, w.id, GAME.id, ok);
      },
      onNext: next,
      onQuit: () => { over = true; endSession(session); go('menu'); },
    });
  };
  next();
}
