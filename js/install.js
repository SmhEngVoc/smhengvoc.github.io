// Telefona / bilgisayara uygulama olarak yükleme düğmesi.
// Chrome ve Edge'de tarayıcının kendi "Yükle" penceresini açar; iPhone'da adımları gösterir.
import { h, toast } from './ui.js';

let deferred = null;           // Chrome'un sakladığı yükleme isteği
const watchers = new Set();
const notify = () => watchers.forEach((f) => f());

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();          // Chrome'un kendi küçük çubuğu yerine bizim düğmemiz
  deferred = e;
  notify();
});
window.addEventListener('appinstalled', () => {
  deferred = null;
  try { localStorage.setItem('mme.installed', '1'); } catch {}
  toast('Uygulama yüklendi 🎉 Ana ekranından açabilirsin.', 4000);
  notify();
});

export const isStandalone = () =>
  matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isMobile = () => /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent) || isIOS();

function helpModal(title, steps) {
  const close = () => bg.remove();
  const bg = h('div', { class: 'modal-bg', onclick: (e) => e.target === bg && close() },
    h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('h2', { style: 'margin:0 0 10px; font-size:20px' }, title),
      h('ol', { class: 'install-steps' }, steps.map((s) => h('li', {}, ...s))),
      h('div', { class: 'modal-actions' }, h('button', { class: 'btn small', type: 'button', onclick: close }, 'Tamam'))));
  document.body.append(bg);
}

/**
 * Yükleme düğmesi. Uygulama zaten yüklü açıldıysa hiçbir şey göstermez.
 * compact: menüdeki küçük hali
 */
export function installButton({ compact = false } = {}) {
  const box = h('div', { class: 'install-box' });
  const draw = () => {
    if (!box.isConnected && box.dataset.drawn) { watchers.delete(draw); return; }
    box.dataset.drawn = '1';
    if (isStandalone()) return box.replaceChildren();
    let onclick = null;
    if (deferred) {
      onclick = async () => {
        const ev = deferred;
        if (!ev) return notify();
        deferred = null;
        ev.prompt();
        const { outcome } = await ev.userChoice.catch(() => ({ outcome: 'dismissed' }));
        if (outcome === 'dismissed') toast('İstediğin zaman buradan yükleyebilirsin.');
        notify();
      };
    } else if (isIOS()) {
      onclick = () => helpModal('iPhone\'a ekle', [
        ['Bu sayfayı ', h('b', {}, 'Safari'), ' ile aç.'],
        ['Alttaki ', h('b', {}, 'Paylaş'), ' düğmesine (kare ve yukarı ok ⬆️) dokun.'],
        [h('b', {}, 'Ana Ekrana Ekle'), ' seçeneğini seç, sonra ', h('b', {}, 'Ekle'), ' de.'],
      ]);
    } else if (isMobile()) {
      onclick = () => helpModal('Telefona yükle', [
        ['Bu sayfayı ', h('b', {}, 'Chrome'), ' ile aç.'],
        ['Sağ üstteki ', h('b', {}, '⋮'), ' menüye dokun.'],
        [h('b', {}, 'Uygulamayı yükle'), ' ya da ', h('b', {}, 'Ana ekrana ekle'), ' seçeneğine dokun.'],
      ]);
    } else {
      return box.replaceChildren(); // bilgisayarda Chrome yükleme sunmadıysa düğme gösterme
    }
    box.replaceChildren(compact
      ? h('button', { class: 'btn secondary small install-btn', type: 'button', onclick }, '📲 Uygulamayı yükle')
      : h('div', { class: 'install-card' },
        h('div', { class: 'install-ico', 'aria-hidden': 'true' }, '📲'),
        h('div', { class: 'grow' }, h('b', {}, 'Uygulama olarak yükle'),
          h('div', { class: 'muted small' }, 'Ana ekranından tek dokunuşla aç; tam ekran ve daha hızlı.')),
        h('button', { class: 'btn small', type: 'button', onclick }, 'Yükle')));
  };
  watchers.add(draw);
  draw();
  return box;
}
