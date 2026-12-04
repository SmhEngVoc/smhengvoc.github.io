// Önceki soruyu görme: cevaplanan sorunun son hâli (doğru/yanlış işaretleriyle) saklanır, sadece bakılır, cevap değişmez
import { h } from './ui.js';
import { pauseGameClock, resumeGameClock } from './feedback.js';
import { openLookup } from './lookup.js';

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
  const look = h('button', { type: 'button', class: 'btn ghost small' }, '🔎 Webde bak');
  const draw = () => {
    const e = hist[at];
    body.replaceChildren(...e.clones.map((c) => c.cloneNode(true)));
    pos.textContent = `${hist.length - at}. önceki soru · ${at + 1} / ${hist.length}`;
    back.disabled = at === 0; fwd.disabled = at === hist.length - 1;
    look.hidden = !(e.word || e.sentence);
    look.onclick = () => { close(); e.word ? openLookup(e.word, e.sentence ? [e.sentence] : []) : openLookup(null, [e.sentence]); };
  };
  const box = h('div', { class: 'modal prev-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Önceki soru' },
    h('div', { class: 'prev-head' },
      h('b', { class: 'grow' }, 'Önceki soru'),
      h('button', { class: 'btn ghost small', type: 'button', onclick: close }, 'Kapat')),
    h('p', { class: 'muted small', style: 'margin:0 0 8px' }, 'Sadece bakabilirsin; cevabın değişmez. Oyunun süresi bu pencere açıkken durur.'),
    body,
    h('div', { class: 'prev-nav' }, back, pos, fwd, h('span', { class: 'grow' }), look));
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
