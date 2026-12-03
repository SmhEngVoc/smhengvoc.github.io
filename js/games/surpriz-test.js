// Sürpriz Test — Hızlı Test gibi, ama her sorunun yönü rastgele:
// İngilizce → Türkçe, Türkçe → İngilizce, Kelime → Açıklama, Açıklama → Kelime
import { h } from '../ui.js';
import { go } from '../app.js';
import { getProfile } from '../sb.js';
import {
  setupScreen, buildQuestion, questionView, resultView, recordAnswer, TYPES,
  startSession, endSession, useGuestPlay, fmtTime, autosave, deleteSave, loadResume, byIds,
} from '../game.js';

const GAME = {
  id: 'surpriz_test',
  title: 'Sürpriz Test',
  icon: '🔀',
  desc: 'Her soru farklı yönden gelir: kimi İngilizceden Türkçeye, kimi tersi; kimi kelimeden açıklamaya, kimi açıklamadan kelimeye.',
  fields: ['levels', 'cats', 'age', 'count', 'choices'],
  countLabel: 'Soru sayısı',
  defaults: { type: null },
};

// Sorulabilecek yönler; açıklaması olmayan kelimede açıklamalı yönler çıkmaz
const DIRS = ['en_tr', 'tr_en', 'en_desc', 'desc_en'];
const pickDir = (w) => {
  const ok = DIRS.filter((t) => TYPES[t].ok(w));
  return ok[Math.floor(Math.random() * ok.length)] || 'en_tr';
};

export async function surprizTestScreen(p) {
  const me = await getProfile();
  if (!me) return go('giris');
  if (p?.resume) {
    const r = await loadResume(me, GAME.id, () => surprizTestScreen());
    if (!r) return;
    const words = byIds(r.data.words, r.st.ids);
    const wrongIds = new Set(r.st.wrongIds);
    return play(r.st.cfg, words, r.data, me, { ...r.st, wrong: words.filter((w) => wrongIds.has(w.id)) });
  }
  setupScreen({ ...GAME, onStart: (cfg, words, data) => play(cfg, words, data, me) }, me);
}

async function play(cfg, words, data, me, rs = null) {
  const session = await startSession(me, GAME.id);
  const t0 = Date.now() - (rs?.elapsed || 0);
  let i = rs ? Math.min(rs.pos, words.length) : 0, correct = rs?.correct || 0;
  const wrong = (rs?.wrong || []).map((w) => ({ word: w }));
  const save = () => autosave(me, GAME, `Soru ${i} / ${words.length} · ${correct} doğru`, {
    cfg, ids: words.map((w) => w.id), pos: i, correct, wrongIds: wrong.map((q) => q.word.id), elapsed: Date.now() - t0,
  });

  const finish = () => {
    endSession(session);
    deleteSave(me, GAME.id);
    const total = Math.max(1, correct + wrong.length); // hata bildirilen sorular sayılmaz
    const pct = Math.round((correct / total) * 100);
    resultView({
      title: GAME.title,
      award: { me, game: GAME.id, total: correct + wrong.length, correct },
      stats: {
        emoji: pct >= 80 ? '🏆' : pct >= 50 ? '👏' : '💪',
        headline: pct >= 80 ? 'Harika!' : pct >= 50 ? 'Güzel gidiyor!' : 'Pratik yaptıkça gelişeceksin!',
        items: [['Doğru', correct, 'ok'], ['Yanlış', wrong.length, 'bad'], ['Başarı', '%' + pct], ['Süre', fmtTime(Date.now() - t0)]],
      },
      wrongItems: wrong.map((q) => ({ word: q.word })),
      actions: [
        wrong.length ? h('button', {
          class: 'btn', type: 'button',
          onclick: async () => { if (await useGuestPlay(me, GAME.id)) play(cfg, wrong.map((q) => q.word), data, me); },
        }, `Yanlışları tekrar çalış (${wrong.length})`) : null,
        h('button', { class: 'btn secondary', type: 'button', onclick: () => surprizTestScreen() }, 'Yeni test'),
        h('button', { class: 'btn ghost', type: 'button', onclick: () => go('menu') }, 'Menüye dön'),
      ],
    });
  };

  const next = () => {
    if (i >= words.length) return finish();
    const w = words[i++];
    const dir = pickDir(w);
    const q = buildQuestion(w, dir, cfg.choices, words, data.words);
    questionView({
      title: GAME.title,
      progress: `Soru ${i} / ${words.length}`,
      q,
      timerStart: t0,
      onAnswer: (ok) => {
        if (ok) correct++; else wrong.push(q);
        recordAnswer(me, w.id, GAME.id, ok);
        save();
      },
      onNext: next,
      onQuit: () => { endSession(session); go('menu'); },
    });
  };
  next();
}
