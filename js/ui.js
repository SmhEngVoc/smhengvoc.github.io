// Küçük DOM yardımcıları
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function mount(...nodes) {
  const app = document.getElementById('app');
  app.classList.remove('wide', 'home');
  app.replaceChildren(...nodes.filter((n) => n != null && n !== false));
  window.scrollTo(0, 0);
  const first = app.querySelector('input:not([type=hidden])');
  if (first && matchMedia('(min-width: 560px)').matches) first.focus();
}

let toastTimer;
export function toast(text, ms = 3200) {
  const t = document.getElementById('toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

export const brand = () =>
  h('div', { class: 'brand' },
    h('div', { class: 'logo-mark', 'aria-hidden': 'true' }, 'M'),
    h('div', { class: 'brand-name' }, 'Mind My ', h('span', {}, 'English')));

export function field(label, input, hint) {
  return h('label', { class: 'field' }, h('span', {}, label), input, hint && h('div', { class: 'hint' }, hint));
}

export function passwordInput(attrs = {}) {
  const input = h('input', { type: 'password', autocomplete: 'current-password', required: true, minlength: 6, ...attrs });
  const btn = h('button', {
    type: 'button', class: 'pw-toggle',
    onclick: () => {
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.textContent = show ? 'Gizle' : 'Göster';
    },
  }, 'Göster');
  const wrap = h('div', { class: 'pw-wrap' }, input, btn);
  wrap.input = input;
  return wrap;
}

export function message(type, text) {
  return h('div', { class: `msg ${type}`, role: type === 'error' ? 'alert' : 'status' }, text);
}

// Bir butonu işlem süresince "yükleniyor" durumuna alır
export async function busy(button, fn) {
  const label = button.innerHTML;
  button.disabled = true;
  button.innerHTML = '<span class="spinner"></span>';
  try { return await fn(); }
  finally { button.disabled = false; button.innerHTML = label; }
}

// Formun üstündeki mesaj alanını günceller
export function setMsg(slot, type, text) {
  slot.replaceChildren(text ? message(type, text) : '');
}

// "Benim için Planla": bugün yapılan işleri bu cihazda işaretler (gün: Türkiye saati)
export const trDay = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(d);
const MARK_KEY = 'mme.plan.mark';
export function planMarks() {
  try { const m = JSON.parse(localStorage.getItem(MARK_KEY) || 'null'); return new Set(m?.d === trDay() ? m.k : []); }
  catch { return new Set(); }
}
export function planMark(key) {
  try { const s = planMarks(); s.add(key); localStorage.setItem(MARK_KEY, JSON.stringify({ d: trDay(), k: [...s] })); } catch {}
}
