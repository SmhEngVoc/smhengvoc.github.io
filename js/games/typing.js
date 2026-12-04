// Yazmalı oyunların ortak motoru (Kayıp Harfler, Dinle ve Yaz)
// Kurallar: sınırsız deneme, soru sayısı kadar ipucu (her biri bir harf açar), toplam 3 pas,
// büyük/küçük harf ve boşluk önemsiz. İstatistik tutulmaz, sonuç sadece o oyuna aittir.
import { h, mount } from '../ui.js';
import { go } from '../app.js';
import { stopSpeaking } from '../speech.js';
import { resultView, startSession, endSession, fmtTime, confirmQuit, key, useGuestPlay, autosave, deleteSave, loadResume, byIds } from '../game.js';
import { setFeedbackContext } from '../feedback.js';
import { pushPrev } from '../prevq.js';

export const isLetter = (ch) => /[a-z]/i.test(ch);
export const letterCount = (s) => [...s].filter(isLetter).length;
const norm = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
const MAX_PASS = 3;

/**
 * game: { id, title, initialReveal(text) → Set<indeks>, prompt(word, ctx) → element, onShow?(word),
 *         accepts?(typed, word, data) → bool  (alternatif doğru cevaplar), restart() }
 */
export async function runTyping(game, cfg, words, data, me, rs = null) {
  const session = await startSession(me, game.id);
  const t0 = Date.now() - (rs?.elapsed || 0);
  let hintsLeft = rs?.hintsLeft ?? words.length;
  let passesLeft = rs?.passesLeft ?? MAX_PASS;
  const results = rs?.results || []; // { word, status: 'dogru' | 'yanlis' | 'pas' | 'bos' }
  let i = results.length, over = false;
  const save = () => autosave(me, game, `Kelime ${results.length} / ${words.length} · ${results.filter((r) => r.status === 'dogru').length} doğru`, {
    cfg, ids: words.map((w) => w.id), hintsLeft, passesLeft, elapsed: Date.now() - t0,
    results: results.map((r) => ({ id: r.word.id, status: r.status, note: r.note || null })),
  });

  const finish = () => {
    if (over) return;
    over = true;
    stopSpeaking();
    endSession(session);
    deleteSave(me, game.id);
    for (let k = results.length; k < words.length; k++) results.push({ word: words[k], status: 'bos' });
    const n = (s) => results.filter((r) => r.status === s).length;
    const wrong = results.filter((r) => r.status === 'yanlis' || r.status === 'pas');
    const pct = Math.round((n('dogru') / Math.max(1, words.length - n('atlandi'))) * 100); // hata bildirilenler sayılmaz
    resultView({
      title: game.title,
      award: { me, game: game.id, total: words.length - n('atlandi'), correct: n('dogru') },
      stats: {
        emoji: pct >= 80 ? '🏆' : pct >= 50 ? '👏' : '💪',
        headline: n('bos') ? 'Oyun bitti.' : pct >= 80 ? 'Harika yazıyorsun!' : 'Pratik yaptıkça gelişeceksin!',
        items: [['Doğru', n('dogru'), 'ok'], ['Yanlış', wrong.length, 'bad'],
          ...(n('bos') ? [['Cevaplanmadı', n('bos')]] : []), ['Süre', fmtTime(Date.now() - t0)]],
      },
      extra: h('p', { class: 'muted center' }, 'Doğru: ilk denemede ve ipucusuz bilinen kelimeler. Bu oyunda istatistik kaydedilmez.'),
      wrongItems: wrong.map((r) => ({ word: r.word, note: r.status === 'pas' ? 'Pas' : r.note })),
      actions: [
        wrong.length ? h('button', {
          class: 'btn', type: 'button',
          onclick: async () => { if (await useGuestPlay(me, game.id)) runTyping(game, cfg, wrong.map((r) => r.word), data, me); },
        }, `Yanlışları tekrar çalış (${wrong.length})`) : null,
        h('button', { class: 'btn secondary', type: 'button', onclick: game.restart }, 'Yeni oyun'),
        h('button', { class: 'btn ghost', type: 'button', onclick: () => go('menu') }, 'Menüye dön'),
      ],
    });
  };

  const next = () => {
    if (over) return;
    if (i >= words.length) return finish();
    const w = words[i++];
    const text = w.en.trim();
    const chars = [...text];
    const revealed = game.initialReveal(text);
    let attempts = 0, usedHint = false, done = false;

    const boxes = h('div', { class: 'letters', 'aria-hidden': 'true' });
    const input = h('input', {
      class: 'type-input', type: 'text', autocomplete: 'off', autocorrect: 'off', autocapitalize: 'off',
      spellcheck: 'false', inputmode: 'text', enterkeyhint: 'done', 'aria-label': 'Cevabını yaz',
      maxlength: chars.length + 5, placeholder: 'Kelimeyi yaz',
    });
    const msg = h('div', { class: 'type-msg' });

    const draw = () => {
      const typed = [...input.value.toLowerCase()].filter(isLetter);
      let t = 0;
      boxes.replaceChildren(...chars.map((ch, idx) => {
        if (!isLetter(ch)) return h('span', { class: 'gap' }, ch === ' ' ? '' : ch);
        const own = typed[t++];
        const show = done ? ch : own || (revealed.has(idx) ? ch : '');
        const cls = 'box' + (revealed.has(idx) ? ' given' : '') + (own && !done ? ' typed' : '') + (done ? ' solved' : '');
        return h('span', { class: cls }, show.toLowerCase());
      }));
    };
    input.addEventListener('input', () => { msg.textContent = ''; draw(); });

    const check = () => {
      if (done || !input.value.trim()) return;
      const typed = norm(input.value);
      const ok = typed === norm(text) || (game.accepts?.(typed, w, data, revealed) ?? false);
      if (ok) {
        done = true;
        const clean = attempts === 0 && !usedHint;
        results.push({ word: w, status: clean ? 'dogru' : 'yanlis', note: usedHint ? 'İpucu' : attempts ? `${attempts} yanlış deneme` : null });
        save();
        input.disabled = true; input.classList.add('right');
        msg.textContent = typed === norm(text) ? 'Doğru! 🎉' : `Kabul edildi! Aradığımız kelime: ${text}`;
        msg.className = 'type-msg ok';
        draw();
        pushPrev([qCard, boxes, msg], { word: w });
        setTimeout(next, typed === norm(text) ? 900 : 1800);
      } else {
        attempts++;
        input.classList.remove('shake'); void input.offsetWidth; input.classList.add('shake');
        msg.textContent = 'Olmadı, tekrar dene.';
        msg.className = 'type-msg bad';
        input.select();
      }
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); check(); } });

    const hintBtn = h('button', { class: 'btn secondary small', type: 'button' });
    const passBtn = h('button', { class: 'btn ghost small', type: 'button' });
    const drawButtons = () => {
      const hidden = chars.some((ch, idx) => isLetter(ch) && !revealed.has(idx));
      hintBtn.textContent = `💡 İpucu (${hintsLeft})`;
      hintBtn.disabled = done || hintsLeft <= 0 || !hidden;
      passBtn.textContent = passesLeft > 0 ? `Pas (${passesLeft})` : 'Oyunu bitir';
      passBtn.disabled = done;
    };
    hintBtn.addEventListener('click', () => {
      const hidden = chars.map((ch, idx) => idx).filter((idx) => isLetter(chars[idx]) && !revealed.has(idx));
      if (!hidden.length || hintsLeft <= 0) return;
      revealed.add(hidden[Math.floor(Math.random() * hidden.length)]);
      hintsLeft--; usedHint = true;
      draw(); drawButtons(); input.focus();
    });
    passBtn.addEventListener('click', () => {
      if (done) return;
      if (passesLeft <= 0) {
        results.push({ word: w, status: 'bos' });
        return finish();
      }
      passesLeft--; done = true;
      results.push({ word: w, status: 'pas' });
      save();
      input.disabled = true;
      msg.textContent = `Cevap: ${text}`;
      msg.className = 'type-msg';
      draw(); drawButtons();
      pushPrev([qCard, boxes, msg], { word: w });
      setTimeout(next, 1800);
    });

    setFeedbackContext({ word: w, el: boxes, onSent: () => { if (done || over) return; done = true; results.push({ word: w, status: 'atlandi' }); save(); next(); } });
    const qCard = h('div', { class: 'question card' }, game.prompt(w, cfg));
    mount(
      h('div', { class: 'game-top' },
        h('button', { class: 'btn ghost small', type: 'button', onclick: async () => {
          if (await confirmQuit()) { over = true; stopSpeaking(); endSession(session); go('menu'); }
        } }, '✕ Çık'),
        h('div', { class: 'game-title' }, game.title),
        h('span', { class: 'timer' }, `${i} / ${words.length}`)),
      qCard,
      boxes,
      h('form', { class: 'type-form', onsubmit: (e) => { e.preventDefault(); check(); } },
        input, h('button', { class: 'btn', type: 'submit' }, 'Kontrol et')),
      msg,
      h('div', { class: 'type-actions' }, hintBtn, passBtn),
    );
    draw(); drawButtons();
    input.focus();
    game.onShow?.(w);
  };
  next();
}

// Kalıba uyuyor mu? (aynı uzunluk, açık harfler aynı yerde)
export function fitsPattern(typed, text, revealed) {
  const a = [...typed], b = [...text.toLowerCase()];
  if (a.length !== b.length) return false;
  return b.every((ch, idx) => (!isLetter(ch) ? a[idx] === ch : !revealed.has(idx) || a[idx] === ch));
}
export { key };

// Kayıttan devam: kayip-harfler ve dinle-yaz ekranları kullanır
export async function resumeTyping(game, me, fallback) {
  const r = await loadResume(me, game.id, fallback);
  if (!r) return;
  const m = new Map(r.data.words.map((w) => [w.id, w]));
  const results = r.st.results.filter((x) => m.has(x.id)).map((x) => ({ word: m.get(x.id), status: x.status, note: x.note }));
  const done = new Set(r.st.results.map((x) => x.id));
  // Cevaplananlar önce, kalanlar sonra (sıra korunur)
  const words = [...results.map((x) => x.word), ...byIds(r.data.words, r.st.ids.filter((id) => !done.has(id)))];
  return runTyping(game, r.st.cfg, words, r.data, me, { ...r.st, results });
}
