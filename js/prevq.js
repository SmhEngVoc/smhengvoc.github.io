// Önceki soruyu görme: cevaplanan sorunun son hâli (doğru/yanlış işaretleriyle) saklanır, sadece bakılır, cevap değişmez
import { h, toast } from './ui.js';
import { getProfile, trError } from './sb.js';
import { pauseGameClock, resumeGameClock, openFeedback } from './feedback.js';
import { openLookup, adminDeleteBtn } from './lookup.js';
import { loadLists, setKind, inKind, openTagSheet } from './lists.js';

const hist = [];
const MAX = 40;

export function resetPrev() { hist.length = 0; refresh(); }

// nodes: sorunun ekrandaki parçaları (cevaptan sonraki hâli). info: { word, sentence, label }
export function pushPrev(nodes, info = {}) {
  const clones = nodes.filter(Boolean).map((n) => {
    const c = n.cloneNode(true);
    c.querySelectorAll('.say, .listen-btns').forEach((x) => x.remove());
    c.querySelectorAll('button, input, textarea, select').forEach((x) => { x.disabled = true; x.tabIndex = -1; });
    c.querySelectorAll('[id]').forEach((x) => x.removeAttribute('id'));
    if (c.id) c.removeAttribute('id');
    return c;
  });
  if (!clones.length) return;
  hist.push({ clones, ...info });
  if (hist.length > MAX) hist.shift();
  refresh();
}

function openPrev(at = hist.length - 1) {
  if (!hist.length) return;
  pauseGameClock();
  const close = () => { bg.remove(); document.removeEventListener('keydown', key); resumeGameClock(); refresh(); };
  const key = (e) => {
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowLeft' && at > 0) { at--; draw(); }
    else if (e.key === 'ArrowRight' && at < hist.length - 1) { at++; draw(); }
  };
  const body = h('div', { class: 'prev-body' });
  const pos = h('span', { class: 'muted small' });
  const back = h('button', { type: 'button', class: 'btn secondary small', onclick: () => { if (at > 0) { at--; draw(); } } }, '◀');
  const fwd = h('button', { type: 'button', class: 'btn secondary small', onclick: () => { if (at < hist.length - 1) { at++; draw(); } } }, '▶');
  const acts = h('div', { class: 'prev-acts' });
  let me = null;
  getProfile().then((p) => { me = p; if (p && !p.isGuest) loadLists(p).then(() => bg.isConnected && draw()).catch(() => {}); if (bg.isConnected) draw(); }).catch(() => {});
  // Önceki kelime için oyundaki düğmelerin karşılıkları: favori, listeler, geri bildirim, webde bak, (admin) sil
  const drawActs = (e) => {
    const w = e.word, member = me && !me.isGuest;
    const fav = w && member ? h('button', { type: 'button', class: 'btn secondary small' }) : null;
    if (fav) {
      const paint = () => { fav.textContent = inKind('fav', w.id) ? '⭐ Favoride' : '☆ Favoriye ekle'; };
      paint();
      fav.onclick = async () => {
        const on = !inKind('fav', w.id);
        try { await setKind(me, 'fav', w.id, on); toast(on ? '⭐ Favorilere eklendi' : 'Favorilerden çıkarıldı'); } catch (err) { toast(trError(err), 4000); }
        paint();
      };
    }
    acts.replaceChildren(...[
      fav,
      w && member ? h('button', { type: 'button', class: 'btn secondary small', onclick: () => { close(); openTagSheet(w); } }, '🏷️ Listeler') : null,
      me ? h('button', { type: 'button', class: 'btn secondary small', onclick: () => { close(); openFeedback(w ? { word: w } : null); } }, w ? '💬 Hata bildir / yorum' : '💬 Yorum yaz') : null,
      (w || e.sentence) ? h('button', { type: 'button', class: 'btn secondary small', onclick: () => { close(); w ? openLookup(w, e.sentence ? [e.sentence] : []) : openLookup(null, [e.sentence]); } }, '🔎 Webde bak') : null,
    ].filter(Boolean));
    if (w?.id && me?.isAdmin) acts.append(h('div', { class: 'prev-admin' }, ...adminDeleteBtn(w, () => draw())));
  };
  const draw = () => {
    const e = hist[at];
    body.replaceChildren(...e.clones.map((c) => c.cloneNode(true)));
    pos.textContent = `${hist.length - at}. önceki soru · ${at + 1} / ${hist.length}`;
    back.disabled = at === 0; fwd.disabled = at === hist.length - 1;
    drawActs(e);
  };
  const box = h('div', { class: 'modal prev-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Önceki soru' },
    h('div', { class: 'prev-head' },
      h('b', { class: 'grow' }, 'Önceki soru'),
      h('button', { class: 'btn ghost small', type: 'button', onclick: close }, 'Kapat')),
    h('p', { class: 'muted small', style: 'margin:0 0 8px' }, 'Sadece bakabilirsin; cevabın değişmez. Oyunun süresi bu pencere açıkken durur.'),
    body,
    h('div', { class: 'prev-nav' }, back, pos, fwd),
    acts);
  const bg = h('div', { class: 'modal-bg', onclick: (e) => e.target === bg && close() }, box);
  document.body.append(bg);
  document.addEventListener('keydown', key);
  draw();
}

// Sol altta duran ◀ Önceki düğmesi: oyunda, en az bir soru cevaplanmışken görünür
let fab;
export function prevFab() {
  fab = h('button', { type: 'button', class: 'prev-fab', hidden: true, 'aria-label': 'Önceki soruyu gör', title: 'Önceki soruyu gör', onclick: () => openPrev() }, '◀ Önceki');
  setInterval(refresh, 500);
  return fab;
}
function refresh() {
  if (!fab) return;
  const inGame = !!document.querySelector('#app .game-top') && !document.querySelector('#app .result');
  fab.hidden = !hist.length || !inGame || !!document.querySelector('.modal-bg') || document.body.classList.contains('feed-on');
}
