// Oyun 4: A'dan Z'ye — her harften bir kelime; şıkların hepsi İngilizce ve aynı harfle başlar
import { h } from '../ui.js';
import { go } from '../app.js';
import { getProfile } from '../sb.js';
import {
  setupScreen, questionView, resultView, recordAnswer, startSession, endSession,
  fmtTime, shuffle, key, conflicts, useGuestPlay, autosave, deleteSave, loadResume, byIds,
} from '../game.js';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
const first = (w) => w.en.trim().charAt(0).toUpperCase();
const pick = (a) => a[Math.floor(Math.random() * a.length)];

const GAME = {
  id: 'a_dan_z',
  title: "A'dan Z'ye",
  icon: '🔤',
  desc: 'A harfinden Z harfine, her harften bir kelime. Şıkların hepsi aynı harfle başlar, dikkatli oku!',
  fields: ['type', 'levels', 'cats', 'age', 'choices'],
  types: ['tr_en', 'desc_en', 'syn'],
  extra: (w) => /^[a-z]/i.test(w.en.trim()),
};

export async function aDanZScreen(p) {
  const me = await getProfile();
  if (!me) return go('giris');
  if (p?.resume) {
    const r = await loadResume(me, GAME.id, () => aDanZScreen());
    if (!r) return;
    return play(r.st.cfg, byIds(r.data.words, r.st.ids), r.data, me, { ...r.st, wrong: byIds(r.data.words, r.st.wrongIds) });
  }
  setupScreen({ ...GAME, onStart: (cfg, words, data) => play(cfg, words, data, me) }, me);
}

// Bir harf için soru: hedef kelime + aynı harfle başlayan yanlış şıklar
function buildLetterQuestion(letter, cfg, pool, all) {
  const targets = shuffle(pool.filter((w) => first(w) === letter));
  for (const w of targets) {
    let prompt, promptLang = 'en', bad = () => false, label;
    if (cfg.type === 'tr_en') {
      prompt = pick(w.tr); promptLang = 'tr'; label = 'İngilizcesi hangisi?';
      bad = (o) => o.tr.some((t) => key(t) === key(prompt));
    } else if (cfg.type === 'desc_en') {
      prompt = w.description; label = 'Bu açıklama hangi kelimenin?';
    } else {
      prompt = pick(w.synonyms); label = 'Hangi kelimenin eş anlamlısı?';
      bad = (o) => key(o.en) === key(prompt) || o.synonyms.some((s) => key(s) === key(prompt)) ||
        w.synonyms.some((s) => key(s) === key(o.en));
    }
    const used = new Set([key(w.en)]);
    const wrong = [];
    const take = (cands) => {
      for (const o of shuffle(cands)) {
        if (wrong.length >= cfg.choices - 1) break;
        if (first(o) !== letter || conflicts(w, o) || bad(o) || used.has(key(o.en))) continue;
        used.add(key(o.en)); wrong.push(o.en);
      }
    };
    // Önce seçilen filtrelerden, yetmezse tüm veritabanından aynı harfle başlayanlar
    take(pool);
    take(all);
    if (wrong.length < cfg.choices - 1) continue; // bu kelimeyle yeterli şık çıkmadı, başka kelime dene
    const options = shuffle([{ text: w.en, correct: true }, ...wrong.map((t) => ({ text: t, correct: false }))]);
    return { word: w, type: cfg.type, prompt, promptLang, correct: w.en, optLang: 'en', options, label };
  }
  return null; // harf atlanır
}

async function play(cfg, pool, data, me, rs = null) {
  const session = await startSession(me, GAME.id);
  const t0 = Date.now() - (rs?.elapsed || 0);
  const result = { ...(rs?.result || {}) }; // harf → 'ok' | 'bad' | 'skip'
  const wrong = (rs?.wrong || []).map((w) => ({ word: w }));
  let li = rs?.li || 0, asked = rs?.asked || 0;
  const save = () => autosave(me, GAME, `Harf ${LETTERS[li - 1] || 'A'} · ${Object.values(result).filter((v) => v === 'ok').length} doğru`, {
    cfg, ids: pool.map((w) => w.id), li, asked, result, wrongIds: wrong.map((q) => q.word.id), elapsed: Date.now() - t0,
  });

  const finish = () => {
    endSession(session);
    deleteSave(me, GAME.id);
    const ok = Object.values(result).filter((v) => v === 'ok').length;
    const bad = Object.values(result).filter((v) => v === 'bad').length;
    const skip = Object.values(result).filter((v) => v === 'skip').length;
    resultView({
      title: GAME.title,
      award: { me, game: GAME.id, total: ok + bad, correct: ok },
      stats: {
        emoji: bad === 0 && ok ? '🏆' : '🔤',
        headline: asked ? `${asked} harften ${ok} tanesini bildin!` : 'Bu filtrelerle hiçbir harf için soru oluşturulamadı.',
        items: [['Doğru', ok, 'ok'], ['Yanlış', bad, 'bad'], ['Atlanan', skip], ['Süre', fmtTime(Date.now() - t0)]],
      },
      extra: h('div', { class: 'card' },
        h('div', { class: 'alphabet' }, LETTERS.map((l) =>
          h('span', { class: 'abc ' + result[l], title: { ok: 'Doğru', bad: 'Yanlış', skip: 'Kelime yok, atlandı' }[result[l]] }, l))),
        skip ? h('p', { class: 'muted center' }, 'Gri harfler için yeterli kelime bulunamadı. Kelime ekledikçe daha çok harf sorulur.') : null),
      wrongItems: wrong.map((q) => ({ word: q.word })),
      actions: [
        h('button', { class: 'btn', type: 'button', onclick: () => aDanZScreen() }, 'Tekrar oyna'),
        h('button', { class: 'btn ghost', type: 'button', onclick: () => go('menu') }, 'Menüye dön'),
      ],
    });
  };

  const next = () => {
    while (li < LETTERS.length) {
      const letter = LETTERS[li++];
      const q = buildLetterQuestion(letter, cfg, pool, data.words);
      if (!q) { result[letter] = 'skip'; continue; }
      asked++;
      return questionView({
        title: GAME.title,
        progress: `Harf ${li} / 26`,
        badge: letter,
        label: q.label,
        q,
        timerStart: t0,
        onAnswer: (ok) => {
          result[letter] = ok ? 'ok' : 'bad';
          if (!ok) wrong.push(q);
          recordAnswer(me, q.word.id, GAME.id, ok);
          save();
        },
        onNext: next,
        onQuit: () => { endSession(session); go('menu'); },
      });
    }
    finish();
  };
  next();
}

// Testlerde kullanmak için
export { buildLetterQuestion };
