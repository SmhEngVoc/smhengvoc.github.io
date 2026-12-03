// Oyun 11: Çengel Bulmaca — cevaplar hep İngilizce; ipucu türe göre Türkçe karşılıklar ya da İngilizce açıklama
import { h, mount, toast } from '../ui.js';
import { go } from '../app.js';
import { getProfile } from '../sb.js';
import { speakBtn, stopSpeaking } from '../speech.js';
import {
  setupScreen, eligibleWords, shuffle, conflicts, resultView, startSession, endSession, fmtTime, confirmQuit, useGuestPlay,
  autosave, deleteSave, loadResume,
} from '../game.js';
import { setFeedbackContext } from '../feedback.js';

const GAME = {
  id: 'bulmaca',
  title: 'Çengel Bulmaca',
  icon: '🧠',
  desc: 'Kesişen kelimelerle bulmacayı doldur. Cevaplar İngilizce; ipucu Türkçe karşılıklar ya da İngilizce açıklama. Bu oyunda istatistik tutulmaz.',
  fields: ['type', 'levels', 'cats', 'age', 'count'],
  types: ['tr_en', 'desc_en'],
  countLabel: 'Kelime sayısı',
  counts: [6, 8, 10, 12, 15],
  defaults: { count: 10 },
  extra: (w) => /^[a-z]{3,12}$/i.test(w.en.trim()),
  minWords: 4,
  minWordsMsg: 'Bulmaca için bu filtrelerde en az 4 uygun kelime gerekiyor (3-12 harfli, tek kelime).',
};
const MAX = 13;          // ızgara en fazla 13x13
const A = 'a', D = 'd';  // yatay / dikey

export async function bulmacaScreen(p) {
  const me = await getProfile();
  if (!me) return go('giris');
  if (p?.resume) {
    const r = await loadResume(me, GAME.id, () => bulmacaScreen());
    if (!r) return;
    const m = new Map(r.data.words.map((w) => [w.id, w]));
    if (!r.st.layout.every((x) => m.has(x.id))) {
      deleteSave(me, GAME.id);
      toast('Bu bulmacadaki bir kelime silinmiş, bulmacaya devam edilemiyor.', 4000);
      return bulmacaScreen();
    }
    return play(r.st.cfg, [], r.data, me, r.st);
  }
  setupScreen({ ...GAME, onStart: (cfg, words, data) => play(cfg, words, data, me) }, me);
}

// ================================================================ bulmaca üretimi
/**
 * Kelimeleri kesiştirerek yerleştirir. Birkaç farklı sırayla dener, en çok kelime sığan
 * (eşitse en küçük alanlı) sonucu döndürür. Dönen: { rows, cols, words: [{w, ans, r, c, dir}] }
 */
export function buildCrossword(cands, target, tries = 40, maxSize = MAX) {
  let best = null;
  for (let t = 0; t < tries; t++) {
    const order = shuffle(cands).sort((x, y) => y.ans.length - x.ans.length + (Math.random() - 0.5) * 3);
    const res = attempt(order, target, maxSize);
    if (!best || res.words.length > best.words.length ||
      (res.words.length === best.words.length && res.rows * res.cols < best.rows * best.cols)) best = res;
    if (best.words.length >= target && t > 10) break;
  }
  return best;
}

function attempt(order, target, maxSize) {
  const cell = new Map();   // "r,c" -> { ch, dirs:Set }
  const placed = [];
  let minR = 0, maxR = 0, minC = 0, maxC = 0;
  const k = (r, c) => r + ',' + c;
  const at = (r, c) => cell.get(k(r, c));

  const fits = (ans, r, c, dir) => {
    const dr = dir === D ? 1 : 0, dc = dir === A ? 1 : 0;
    const n = ans.length;
    const r2 = r + dr * (n - 1), c2 = c + dc * (n - 1);
    if (Math.max(maxR, r2) - Math.min(minR, r) + 1 > maxSize) return -1;
    if (Math.max(maxC, c2) - Math.min(minC, c) + 1 > maxSize) return -1;
    if (at(r - dr, c - dc) || at(r2 + dr, c2 + dc)) return -1; // baş ve son komşusu boş olmalı
    let cross = 0;
    for (let i = 0; i < n; i++) {
      const rr = r + dr * i, cc = c + dc * i;
      const x = at(rr, cc);
      if (x) {
        if (x.ch !== ans[i] || x.dirs.has(dir)) return -1;
        cross++;
      } else {
        // Yan komşular boş olmalı (yan yana paralel kelime oluşmasın)
        if (at(rr + dc, cc + dr) || at(rr - dc, cc - dr)) return -1;
      }
    }
    return cross;
  };
  const put = (w, ans, r, c, dir) => {
    const dr = dir === D ? 1 : 0, dc = dir === A ? 1 : 0;
    for (let i = 0; i < ans.length; i++) {
      const rr = r + dr * i, cc = c + dc * i;
      const x = at(rr, cc) || { ch: ans[i], dirs: new Set() };
      x.dirs.add(dir);
      cell.set(k(rr, cc), x);
      minR = Math.min(minR, rr); maxR = Math.max(maxR, rr); minC = Math.min(minC, cc); maxC = Math.max(maxC, cc);
    }
    placed.push({ w, ans, r, c, dir });
  };

  const [first, ...rest] = order;
  put(first.w, first.ans, 0, 0, Math.random() < 0.5 ? A : D);
  const skipped = [];
  const tryPlace = (cand) => {
    let bestPos = null, bestScore = 0;
    for (const p of placed) {
      for (let i = 0; i < p.ans.length; i++) {
        const pr = p.r + (p.dir === D ? i : 0), pc = p.c + (p.dir === A ? i : 0);
        const dir = p.dir === A ? D : A;
        for (let j = 0; j < cand.ans.length; j++) {
          if (cand.ans[j] !== p.ans[i]) continue;
          const r = dir === D ? pr - j : pr, c = dir === A ? pc - j : pc;
          const s = fits(cand.ans, r, c, dir);
          if (s <= 0) continue;
          const score = s * 10 + Math.random() * 5;
          if (score > bestScore) { bestScore = score; bestPos = [r, c, dir]; }
        }
      }
    }
    if (!bestPos) return false;
    put(cand.w, cand.ans, ...bestPos);
    return true;
  };
  for (const cand of rest) {
    if (placed.length >= target) break;
    if (!tryPlace(cand)) skipped.push(cand);
  }
  // Atlananlara bir şans daha (yeni kesişimler oluşmuş olabilir)
  for (const cand of skipped) { if (placed.length >= target) break; tryPlace(cand); }

  for (const p of placed) { p.r -= minR; p.c -= minC; }
  return { rows: maxR - minR + 1, cols: maxC - minC + 1, words: placed };
}

// Numaralandırma: soldan sağa, yukarıdan aşağı okunuşa göre
function numberWords(cw) {
  const starts = new Map();
  for (const p of cw.words) starts.set(p.r + ',' + p.c, true);
  const keys = [...starts.keys()].map((s) => s.split(',').map(Number)).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const num = new Map(keys.map(([r, c], i) => [r + ',' + c, i + 1]));
  for (const p of cw.words) p.num = num.get(p.r + ',' + p.c);
  return num;
}

// ================================================================ oyun
async function play(cfg, picked, data, me, rs = null) {
  const cw = rs ? restoreLayout(rs, data) : makePuzzle(cfg, picked, data);
  if (!cw) return bulmacaScreen();
  const nums = numberWords(cw);

  const session = await startSession(me, GAME.id);
  const t0 = Date.now() - (rs?.elapsed || 0);
  return run(cfg, cw, nums, data, me, session, t0, rs);
}

function restoreLayout(rs, data) {
  const m = new Map(data.words.map((w) => [w.id, w]));
  return { rows: rs.rows, cols: rs.cols, words: rs.layout.map((x) => ({ w: m.get(x.id), ans: x.ans, r: x.r, c: x.c, dir: x.dir })) };
}

function makePuzzle(cfg, picked, data) {
  // Seçilen kelimelerle başla, sığmazsa havuzdan yenilerini dene
  const seen = new Set();
  const cands = [];
  for (const w of [...picked, ...shuffle(eligibleWords(data, cfg, GAME.extra))]) {
    const ans = w.en.trim().toLowerCase();
    if (seen.has(ans)) continue;
    // Aynı anlamı taşıyan kelimeler aynı bulmacada olmasın (ör. home / house: "ev")
    if (cands.some((c) => conflicts(c.w, w))) continue;
    seen.add(ans);
    cands.push({ w, ans });
    if (cands.length >= Math.max(60, cfg.count * 4)) break;
  }
  const cw = buildCrossword(cands, cfg.count);
  if (cw.words.length < 2) {
    toast('Bu kelimelerle bulmaca kurulamadı. Filtreleri genişletmeyi dene.', 4000);
    return null;
  }
  if (cw.words.length < cfg.count) toast(`${cw.words.length} kelime bulmacaya sığdı.`, 3000);
  return cw;
}

function run(cfg, cw, nums, data, me, session, t0, rs) {
  const clueOf = (w) => (cfg.type === 'desc_en' ? w.description : w.tr.join(', '));
  const clueLang = cfg.type === 'desc_en' ? 'en' : 'tr';

  // Hücreler
  const cells = new Map(); // "r,c" -> { r, c, ans, val, given, el, words: {a, d} }
  const key = (r, c) => r + ',' + c;
  cw.words.forEach((p, idx) => {
    for (let i = 0; i < p.ans.length; i++) {
      const r = p.r + (p.dir === D ? i : 0), c = p.c + (p.dir === A ? i : 0);
      const x = cells.get(key(r, c)) || { r, c, ans: p.ans[i], val: '', given: false, words: {} };
      x.words[p.dir] = idx;
      cells.set(key(r, c), x);
    }
    p.cells = [...Array(p.ans.length)].map((_, i) => key(p.r + (p.dir === D ? i : 0), p.c + (p.dir === A ? i : 0)));
    p.solved = false; p.helped = false;
  });
  // Kayıttan dönülüyorsa yazılan harfler ve açılan ipuçları
  if (rs) {
    for (const [k2, v] of Object.entries(rs.vals || {})) { const x = cells.get(k2); if (x) x.val = v; }
    for (const k2 of rs.given || []) { const x = cells.get(k2); if (x) x.given = true; }
    for (const p of cw.words) {
      if (p.cells.every((k2) => cells.get(k2).val === cells.get(k2).ans)) {
        p.solved = true; p.helped = p.cells.some((k2) => cells.get(k2).given);
      }
    }
  }

  let sel = null, dir = A, hints = rs?.hints || 0, over = false;
  const save = () => {
    if (over) return;
    const vals = {}, given = [];
    for (const [k2, x] of cells) { if (x.val) vals[k2] = x.val; if (x.given) given.push(k2); }
    if (!Object.keys(vals).length) return;
    autosave(me, GAME, `${cw.words.filter((p) => p.solved).length} / ${cw.words.length} kelime çözüldü`, {
      cfg, rows: cw.rows, cols: cw.cols, layout: cw.words.map((p) => ({ id: p.w.id, ans: p.ans, r: p.r, c: p.c, dir: p.dir })),
      vals, given, hints, elapsed: Date.now() - t0,
    });
  };
  const grid = h('div', { class: 'cw-grid', style: `grid-template-columns: repeat(${cw.cols}, 1fr); --cols: ${cw.cols}` });
  // Yakınlaştırma: sayfa değil sadece bulmaca büyür, klavye yerinde kalır (iki parmakla ya da − / + ile)
  const ZKEY = 'mme.cw.zoom';
  let zoom = 1;
  try { zoom = Math.min(3, Math.max(1, Number(localStorage.getItem(ZKEY)) || 1)); } catch {}
  const wrap = h('div', { class: 'cw-wrap' }, grid);
  const zoomLabel = h('span', { class: 'cw-zoom-val' });
  const setZoom = (z, cx, cy) => {
    const old = zoom;
    zoom = Math.round(Math.min(3, Math.max(1, z)) * 100) / 100;
    // Parmakların (ya da ortanın) altındaki nokta yerinde kalsın
    const rect = wrap.getBoundingClientRect();
    const px = cx ?? rect.left + wrap.clientWidth / 2, py = cy ?? rect.top + wrap.clientHeight / 2;
    const ox = wrap.scrollLeft + (px - rect.left), oy = wrap.scrollTop + (py - rect.top);
    grid.style.setProperty('--z', zoom);
    wrap.classList.toggle('zoomed', zoom > 1);
    const k = zoom / old;
    wrap.scrollLeft = ox * k - (px - rect.left);
    wrap.scrollTop = oy * k - (py - rect.top);
    zoomLabel.textContent = Math.round(zoom * 100) + '%';
    try { localStorage.setItem(ZKEY, String(zoom)); } catch {}
  };
  const zoomBar = h('div', { class: 'cw-zoom', role: 'group', 'aria-label': 'Yakınlaştırma' },
    h('button', { class: 'cw-zbtn', type: 'button', 'aria-label': 'Uzaklaştır', onclick: () => { setZoom(zoom - 0.25); scrollToSel(); } }, '−'),
    zoomLabel,
    h('button', { class: 'cw-zbtn', type: 'button', 'aria-label': 'Yakınlaştır', onclick: () => { setZoom(zoom + 0.25); scrollToSel(); } }, '+'));
  // İki parmakla yakınlaştırma
  const pts = new Map();
  let pinch = null;
  const dist = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  const mid = () => { const [a, b] = [...pts.values()]; return [(a.x + b.x) / 2, (a.y + b.y) / 2]; };
  wrap.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch') return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2) pinch = { d: dist(), z: zoom };
  });
  wrap.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pts.size === 2) { e.preventDefault(); const [mx, my] = mid(); setZoom(pinch.z * (dist() / pinch.d), mx, my); }
  });
  const endPt = (e) => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; };
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((t) => wrap.addEventListener(t, endPt));
  // Ctrl + tekerlek (bilgisayarda dokunmatik yüzeyle yakınlaştırma)
  wrap.addEventListener('wheel', (e) => { if (e.ctrlKey) { e.preventDefault(); setZoom(zoom * (e.deltaY < 0 ? 1.1 : 0.9), e.clientX, e.clientY); } }, { passive: false });
  // Seçili kare yakınlaştırılmış bulmacada görünür kalsın
  const scrollToSel = () => {
    if (zoom <= 1 || !sel?.el) return;
    const w = wrap.getBoundingClientRect(), c = sel.el.getBoundingClientRect();
    if (c.left < w.left) wrap.scrollLeft -= w.left - c.left + 8;
    else if (c.right > w.right) wrap.scrollLeft += c.right - w.right + 8;
    if (c.top < w.top) wrap.scrollTop -= w.top - c.top + 8;
    else if (c.bottom > w.bottom) wrap.scrollTop += c.bottom - w.bottom + 8;
  };
  for (let r = 0; r < cw.rows; r++) {
    for (let c = 0; c < cw.cols; c++) {
      const x = cells.get(key(r, c));
      if (!x) { grid.append(h('div', { class: 'cw-void' })); continue; }
      x.chEl = h('span', { class: 'cw-ch' });
      x.el = h('div', { class: 'cw-cell', onclick: () => select(x, true) },
        nums.get(key(r, c)) ? h('span', { class: 'cw-num' }, nums.get(key(r, c))) : null, x.chEl);
      grid.append(x.el);
    }
  }

  // Ekran klavyesi: telefonun kendi klavyesi açılınca sayfa kaydığı için harfler buradan yazılır.
  // Bilgisayarda fiziksel klavye de çalışır (aşağıdaki keydown).
  const KEYS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
  const kbBtn = (label, cls, fn, aria) => {
    const b = h('button', { type: 'button', class: 'cw-key' + (cls ? ' ' + cls : ''), 'aria-label': aria || label }, label);
    // Dokunur dokunmaz yaz; odak almasın (odak alan düğme sayfayı kaydırabilir)
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); fn(); });
    b.addEventListener('click', (e) => { if (e.detail === 0) fn(); }); // klavye ile Enter/Space
    return b;
  };
  const keyboard = h('div', { class: 'cw-kb', role: 'group', 'aria-label': 'Harf klavyesi' },
    ...KEYS.map((row, ri) => h('div', { class: 'cw-kb-row' },
      ...[...row].map((ch) => kbBtn(ch.toUpperCase(), '', () => typeLetter(ch))),
      ri === 2 ? kbBtn('⌫', 'wide', () => erase(), 'Sil') : null)),
    h('div', { class: 'cw-kb-row' },
      kbBtn('‹ Önceki', 'wide2', () => nextWord(-1), 'Önceki kelime'),
      kbBtn('Yön ⇄', 'wide2', () => toggleDir(), 'Yönü değiştir'),
      kbBtn('Sonraki ›', 'wide2', () => nextWord(1), 'Sonraki kelime')));
  const clueBar = h('div', { class: 'cw-clue' });
  const across = h('ol', { class: 'cw-list' });
  const down = h('ol', { class: 'cw-list' });
  const timer = h('span', { class: 'timer' });
  const tick = setInterval(() => { if (!timer.isConnected) return clearInterval(tick); timer.textContent = '⏱ ' + fmtTime(Date.now() - t0); }, 1000);
  timer.textContent = '⏱ 0 sn';

  const curWord = () => (sel ? cw.words[sel.words[dir] ?? sel.words[dir === A ? D : A]] : null);

  const draw = () => {
    const w = curWord();
    const inWord = new Set(w ? w.cells : []);
    for (const x of cells.values()) {
      x.chEl.textContent = x.val.toUpperCase();
      x.el.className = 'cw-cell' + (inWord.has(key(x.r, x.c)) ? ' word' : '') + (x === sel ? ' sel' : '') +
        (x.given ? ' given' : '') + (isSolvedCell(x) ? ' ok' : '') + (x.bad ? ' bad' : '');
    }
    if (w) {
      clueBar.replaceChildren(
        h('span', { class: 'cw-clue-num' }, `${w.num} ${w.dir === A ? '→' : '↓'}`),
        h('span', { class: 'cw-clue-text' }, clueOf(w.w), h('span', { class: 'muted' }, ` (${w.ans.length})`)),
        speakBtn(clueOf(w.w), clueLang));
      setFeedbackContext({ word: w.w, el: clueBar });
    } else clueBar.replaceChildren(h('span', { class: 'muted' }, 'Bir kareye dokun.'));
    const item = (p) => h('li', {
      class: (p.solved ? 'done' : '') + (p === w ? ' cur' : ''),
      onclick: () => {
        dir = p.dir; select(cells.get(p.cells.find((k2) => !cells.get(k2).val) || p.cells[0]), false);
        grid.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      },
    }, h('b', {}, p.num + '. '), clueOf(p.w), h('span', { class: 'muted' }, ` (${p.ans.length})`));
    across.replaceChildren(...cw.words.filter((p) => p.dir === A).sort((a, b) => a.num - b.num).map(item));
    down.replaceChildren(...cw.words.filter((p) => p.dir === D).sort((a, b) => a.num - b.num).map(item));
  };
  const isSolvedCell = (x) => Object.values(x.words).some((i) => cw.words[i].solved);
  // Doğru çözülmüş kelimenin ya da ipucuyla açılmış harfin karesi kilitli: değiştirilemez, yazarken atlanır
  const locked = (x) => x.given || isSolvedCell(x);

  function select(x, toggle) {
    if (!x || over) return;
    if (toggle && x === sel && x.words[A] != null && x.words[D] != null) dir = dir === A ? D : A;
    else if (x.words[dir] == null) dir = x.words[A] != null ? A : D;
    sel = x;
    draw();
    scrollToSel();
  }
  function toggleDir() {
    if (!sel || sel.words[A] == null || sel.words[D] == null) return;
    dir = dir === A ? D : A; draw();
  }

  const step = (delta) => {
    const w = curWord();
    if (!w) return;
    const i = w.cells.indexOf(key(sel.r, sel.c));
    const j = i + delta;
    if (j >= 0 && j < w.cells.length) { sel = cells.get(w.cells[j]); draw(); }
  };
  // Kelimede verilen yönde, kilitli kareleri atlayarak bir sonraki boş/değiştirilebilir kare
  const freeFrom = (delta, includeSelf) => {
    const w = curWord();
    if (!w) return null;
    const i = w.cells.indexOf(key(sel.r, sel.c));
    for (let j = includeSelf ? i : i + delta; j >= 0 && j < w.cells.length; j += delta) {
      const x = cells.get(w.cells[j]);
      if (!locked(x)) return x;
    }
    return null;
  };
  const move = (dr, dc) => {
    let r = sel.r + dr, c = sel.c + dc;
    while (r >= 0 && c >= 0 && r < cw.rows && c < cw.cols) {
      const x = cells.get(key(r, c));
      if (x) { dir = dr ? D : A; if (x.words[dir] == null) dir = dir === A ? D : A; sel = x; draw(); return; }
      r += dr; c += dc;
    }
  };

  const checkWords = () => {
    for (const p of cw.words) {
      if (p.solved) continue;
      if (p.cells.every((k2) => cells.get(k2).val === cells.get(k2).ans)) {
        p.solved = true;
        if (p.cells.some((k2) => cells.get(k2).given)) p.helped = true;
      }
    }
    if (cw.words.every((p) => p.solved)) finish(false);
  };

  const typeLetter = (ch) => {
    if (!sel || over) return;
    // Seçili kare kilitliyse kelimedeki sıradaki serbest kareye yaz
    const target = freeFrom(1, true);
    if (!target) { draw(); return; }
    sel = target;
    sel.val = ch.toLowerCase(); sel.bad = false;
    checkWords();
    save();
    if (over) return;
    const nxt = freeFrom(1, false);
    if (nxt) sel = nxt;
    draw();
    scrollToSel();
  };
  const erase = () => {
    if (!sel || over) return;
    if (!locked(sel) && sel.val) sel.val = '';
    else {
      const prev = freeFrom(-1, false);
      if (prev) { sel = prev; sel.val = ''; }
    }
    sel.bad = false;
    save();
    draw();
    scrollToSel();
  };

  const onKey = (e) => {
    if (!grid.isConnected) return document.removeEventListener('keydown', onKey);
    if (over || document.querySelector('.modal-bg') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (/^[a-z]$/i.test(e.key)) { e.preventDefault(); typeLetter(e.key); }
    else if (e.key === 'Backspace') { e.preventDefault(); erase(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); move(0, 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); move(0, -1); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); move(1, 0); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1, 0); }
    else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); nextWord(e.shiftKey ? -1 : 1); }
    else if (e.key === ' ') { e.preventDefault(); toggleDir(); }
  };
  document.addEventListener('keydown', onKey);

  const ordered = () => [...cw.words].sort((a, b) => (a.dir === b.dir ? a.num - b.num : a.dir === A ? -1 : 1));
  const nextWord = (d) => {
    const list = ordered();
    const i = list.indexOf(curWord());
    for (let s = 1; s <= list.length; s++) {
      const p = list[(i + d * s + list.length * 2) % list.length];
      if (!p.solved || s === list.length) { dir = p.dir; select(cells.get(p.cells.find((k2) => !cells.get(k2).val) || p.cells[0]), false); return; }
    }
  };

  const reveal = (x) => { if (!x.given) { x.val = x.ans; x.given = true; x.bad = false; } };
  const hintBtn = h('button', { class: 'btn secondary small', type: 'button', onclick: () => {
    if (!sel || over) return toast('Önce bir kareye dokun.');
    if (locked(sel) || sel.val === sel.ans) { const n = freeFrom(1, false); if (n) { sel = n; draw(); } return; }
    reveal(sel); hints++; checkWords(); save(); if (!over) { const n = freeFrom(1, false); if (n) sel = n; draw(); }
  } }, '💡 Harf aç');
  const wordBtn = h('button', { class: 'btn secondary small', type: 'button', onclick: () => {
    const w = curWord();
    if (!w || over) return toast('Önce bir kareye dokun.');
    if (w.solved) return;
    w.cells.forEach((k2) => { if (cells.get(k2).val !== cells.get(k2).ans) { reveal(cells.get(k2)); hints++; } });
    checkWords(); save(); if (!over) draw();
  } }, 'Kelimeyi aç');
  const checkBtn = h('button', { class: 'btn secondary small', type: 'button', onclick: () => {
    let wrong = 0;
    for (const x of cells.values()) if (x.val && x.val !== x.ans) { x.bad = true; wrong++; }
    draw();
    toast(wrong ? `${wrong} harf yanlış (kırmızı).` : 'Şu ana kadar yazdıkların doğru 👍');
  } }, 'Kontrol et');
  const endBtn = h('button', { class: 'btn ghost small', type: 'button', onclick: async () => {
    if (await confirmQuit('Bulmacayı bitirmek istiyor musun? Çözüm gösterilir, boş kalanlar çözülmemiş sayılır.', 'Bitir')) finish(true);
  } }, 'Bitir');

  function finish(gaveUp) {
    if (over) return;
    over = true;
    clearInterval(tick);
    stopSpeaking();
    endSession(session);
    deleteSave(me, GAME.id);
    const clean = cw.words.filter((p) => p.solved && !p.helped).length;
    const missed = cw.words.filter((p) => !p.solved || p.helped);
    const pct = Math.round((clean / cw.words.length) * 100);
    const showSolved = () => resultView({
      title: GAME.title,
      award: { me, game: GAME.id, total: cw.words.length, correct: clean },
      stats: {
        emoji: !gaveUp && !hints ? '🏆' : pct >= 50 ? '👏' : '💪',
        headline: !gaveUp && !hints ? 'Kusursuz çözdün!' : !gaveUp ? 'Bulmaca tamam!' : 'Bir dahakine!',
        items: [['Kelime', cw.words.length], ['Kendin çözdüğün', clean, 'ok'], ['Açılan harf', hints, hints ? 'bad' : ''], ['Süre', fmtTime(Date.now() - t0)]],
      },
      wrongTitle: 'Yardımla ya da çözülemeyen kelimeler',
      wrongItems: missed.map((p) => ({ word: p.w, note: p.solved ? 'İpucu' : 'Çözülmedi' })),
      actions: [
        h('button', { class: 'btn', type: 'button', onclick: async () => { if (await useGuestPlay(me, GAME.id)) play(cfg, [], data, me); } }, 'Yeni bulmaca'),
        h('button', { class: 'btn secondary', type: 'button', onclick: () => bulmacaScreen() }, 'Ayarları değiştir'),
        h('button', { class: 'btn ghost', type: 'button', onclick: () => go('menu') }, 'Menüye dön'),
      ],
    });
    if (gaveUp) {
      // Çözümü kısa bir süre göster
      for (const x of cells.values()) { if (x.val !== x.ans) { x.missed = true; } x.val = x.ans; }
      for (const x of cells.values()) {
        x.chEl.textContent = x.ans.toUpperCase();
        x.el.className = 'cw-cell' + (x.missed ? ' missed' : ' ok');
      }
      clueBar.replaceChildren(h('span', {}, 'Çözüm'), h('button', { class: 'btn small', type: 'button', onclick: showSolved }, 'Sonuçları gör'));
    } else {
      draw();
      setTimeout(showSolved, 900);
    }
  }

  mount(
    h('div', { class: 'game-top' },
      h('button', { class: 'btn ghost small', type: 'button', onclick: async () => {
        if (await confirmQuit()) { over = true; clearInterval(tick); stopSpeaking(); endSession(session); go('menu'); }
      } }, '✕ Çık'),
      h('div', { class: 'game-title' }, GAME.title),
      timer),
    clueBar,
    zoomBar,
    wrap,
    h('div', { class: 'cw-actions' }, hintBtn, wordBtn, checkBtn, endBtn),
    h('div', { class: 'cw-clues' },
      h('div', {}, h('h3', {}, 'Soldan sağa →'), across),
      h('div', {}, h('h3', {}, 'Yukarıdan aşağı ↓'), down)),
    keyboard,
  );
  document.body.classList.add('cw-on');
  setZoom(zoom);
  // Oyun açıkken sayfanın kendisi yakınlaşmasın (yoksa klavye de büyür/kayar); bulmacanın kendi yakınlaştırması var
  const vp = document.querySelector('meta[name=viewport]');
  const vpOld = vp?.getAttribute('content');
  if (vp) vp.setAttribute('content', vpOld + ', maximum-scale=1, user-scalable=no');
  const cleanup = setInterval(() => {
    if (!grid.isConnected) { document.body.classList.remove('cw-on'); if (vp) vp.setAttribute('content', vpOld); clearInterval(cleanup); }
  }, 500);
  // İlk kelimeyi seç
  const first = ordered().find((p) => !p.solved) || ordered()[0];
  dir = first.dir;
  select(cells.get(first.cells.find((k2) => !cells.get(k2).val) || first.cells[0]), false);
}
