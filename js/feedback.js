// Geri bildirim: her ekranda duran düğme, genel yorum, kelime düzeltme önerisi, "Geri bildirimlerim"
import { h, toast, busy, message } from './ui.js';
import { sb, getProfile, trError } from './sb.js';

export const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
export const FIELDS = [
  ['en', 'İngilizce'], ['tr', 'Türkçe anlamlar'], ['description', 'İngilizce açıklama'], ['synonyms', 'Eş anlamlılar'],
  ['types', 'Tür'], ['examples', 'Örnek cümleler'], ['level', 'Seviye'], ['category_id', 'Kategori'],
];
const LIST = new Set(['tr', 'synonyms', 'types', 'examples']);
const split = (s) => String(s ?? '').split(';').map((x) => x.trim()).filter(Boolean);
const STATUS = { bekliyor: ['Bekliyor', 'soft'], onaylandi: ['Onaylandı', 'ok'], reddedildi: ['Reddedildi', 'bad'], cevaplandi: ['Cevaplandı', 'info'] };
export const statusChip = (s) => h('span', { class: 'chip ' + STATUS[s][1] }, STATUS[s][0]);
export const fmtDate = (t) => new Date(t).toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

// Bir alanın ekranda gösterilecek metni
export function showValue(k, v, cats) {
  if (k === 'category_id') return cats.find((c) => c.id === Number(v))?.name || '—';
  if (LIST.has(k)) return (v || []).join('; ') || '—';
  return v || '—';
}
export function sameValue(k, a, b) {
  if (LIST.has(k)) return JSON.stringify(a || []) === JSON.stringify(b || []);
  if (k === 'category_id') return (a ?? null) == (b ?? null);
  return String(a ?? '').trim() === String(b ?? '').trim();
}

let lookups;
export async function loadLookups() {
  if (lookups) return lookups;
  const [c, t] = await Promise.all([
    sb.from('categories').select('id, name').order('name'),
    sb.from('word_types').select('name'),
  ]);
  return (lookups = { cats: c.data || [], types: (t.data || []).map((x) => x.name) });
}

// Kelimenin tüm bilgileri için düzenlenebilir form. read() → { data, error }
export function wordFields(w, { cats, types }) {
  const inp = (v) => h('input', { value: v ?? '' });
  const ta = (v) => h('textarea', { rows: 2 }, v ?? '');
  const f = {
    en: inp(w.en), tr: inp((w.tr || []).join('; ')), description: ta(w.description), synonyms: inp((w.synonyms || []).join('; ')),
    types: inp((w.types || []).join('; ')), examples: ta((w.examples || []).join('; ')),
    level: h('select', {}, LEVELS.map((l) => h('option', { value: l, selected: l === w.level }, l))),
    category_id: h('select', {}, h('option', { value: '' }, '—'),
      cats.map((c) => h('option', { value: c.id, selected: c.id === w.category_id }, c.name))),
  };
  const hint = { tr: '; ile ayır', synonyms: '; ile ayır', types: types.join(', '), examples: '; ile ayır' };
  const node = h('div', { class: 'form-grid fb-form' }, FIELDS.map(([k, label]) =>
    h('label', { class: 'field' + (['description', 'examples'].includes(k) ? ' full' : '') },
      h('span', {}, label), f[k], hint[k] && h('div', { class: 'hint' }, hint[k]))));
  const read = () => {
    const d = {
      en: f.en.value.trim(), tr: split(f.tr.value), description: f.description.value.trim() || null,
      synonyms: split(f.synonyms.value), types: split(f.types.value).map((x) => x.toLocaleLowerCase('tr')),
      examples: split(f.examples.value), level: f.level.value, category_id: f.category_id.value ? Number(f.category_id.value) : null,
    };
    if (!d.en) return { error: 'İngilizce kelime boş olamaz.' };
    if (!d.tr.length) return { error: 'En az bir Türkçe anlam yazmalısın.' };
    if (!d.types.length) return { error: 'Tür boş olamaz.' };
    const bad = d.types.filter((t) => !types.includes(t));
    if (bad.length) return { error: `Geçersiz tür: ${bad.join(', ')}. Geçerli türler: ${types.join(', ')}.` };
    return { data: d };
  };
  return { node, read };
}

// ---------------------------------------------------------------- oyun bağlamı ve oyun saati
// Oyunlar o an açık olan kelimeyi bildirir. el ekrandan kalkınca bağlam geçersiz sayılır.
let ctx = null;
export function setFeedbackContext(c) { ctx = c; }
const liveCtx = () => (ctx?.word && ctx.el?.isConnected ? ctx : null);
export const currentWord = () => liveCtx()?.word || null;
// Admin oyunda kelimeyi silerse: kelime bu oturumda kaydedilmez, cevaplanmamış soru atlanır
export const deletedWords = new Set();
export function skipCurrent() { liveCtx()?.onSent?.(); }

// Form açıkken oyun saati durur: süreli oyunlar Date.now() yerine gameNow() kullanır
let pausedTotal = 0, pausedAt = null;
export const gameNow = () => (pausedAt ?? Date.now()) - pausedTotal;
const pause = () => { if (pausedAt == null) pausedAt = Date.now(); };
const resume = () => { if (pausedAt != null) { pausedTotal += Date.now() - pausedAt; pausedAt = null; } };
export { pause as pauseGameClock, resume as resumeGameClock };

// ---------------------------------------------------------------- düğme ve bildirim noktası
let fab, dot, lastCheck = 0;
export function feedbackFab() {
  dot = h('span', { class: 'fb-dot', hidden: true });
  const ico = h('span', { class: 'fb-ico', 'aria-hidden': 'true', html: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>' });
  fab = h('button', { type: 'button', class: 'fb-fab', 'aria-label': 'Geri bildirim', title: 'Geri bildirim', hidden: true, onclick: () => openFeedback() }, ico, dot);
  return fab;
}
export function showFab(on) {
  if (!fab) return;
  fab.hidden = !on;
  if (on && Date.now() - lastCheck > 60000) refreshDot();
}
export async function refreshDot() {
  lastCheck = Date.now();
  const me = await getProfile();
  if (!me || !dot) return;
  const { count } = await sb.from('feedback').select('id', { count: 'exact', head: true }).eq('user_id', me.id).eq('user_seen', false);
  dot.hidden = !count;
}

// ---------------------------------------------------------------- pencere
// over: oyunda o an ekranda olmayan bir kelime için (ör. önceki soru) { word } verilebilir; o zaman soru atlanmaz
export async function openFeedback(over = null) {
  const me = await getProfile();
  if (!me) return;
  const c = over || liveCtx();
  pause();
  const body = h('div', { class: 'fb-body' });
  const close = () => { bg.remove(); resume(); document.removeEventListener('keydown', esc); };
  const esc = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', esc);
  const tabsEl = h('div', { class: 'filters' });
  let tab = c ? 'kelime' : 'genel';
  const tabs = [...(c ? [['kelime', `“${c.word.en}” kelimesinde hata var`]] : []), ['genel', 'Yorum yaz'], ['benim', 'Geri bildirimlerim']];
  const drawTabs = () => tabsEl.replaceChildren(...tabs.map(([id, label]) => h('button', {
    type: 'button', class: 'filter' + (tab === id ? ' active' : ''), onclick: () => { tab = id; drawTabs(); draw(); },
  }, label, id === 'benim' && dot && !dot.hidden ? h('span', { class: 'fb-dot inline' }) : null)));

  const sentDone = (text) => { toast(text, 4000); close(); refreshDot(); };
  const limitMsg = (e) => (/FEEDBACK_LIMIT/.test(e.message)
    ? `Bugünlük geri bildirim sınırına ulaştın (${me.isGuest ? 5 : 20}). Yarın tekrar deneyebilirsin.` : trError(e));

  const draw = async () => {
    if (tab === 'genel') {
      const msg = h('textarea', { rows: 5, placeholder: 'Önerin, bulduğun bir hata ya da aklındaki her şey…', 'aria-label': 'Mesajın' });
      const slot = h('div');
      const send = h('button', { class: 'btn', type: 'submit' }, 'Gönder');
      body.replaceChildren(h('form', {
        class: 'fb-form-wrap', onsubmit: (e) => {
          e.preventDefault();
          if (!msg.value.trim()) return slot.replaceChildren(message('error', 'Bir şeyler yazmalısın.'));
          busy(send, async () => {
            const { error } = await sb.from('feedback').insert({ kind: 'genel', message: msg.value.trim() });
            if (error) return slot.replaceChildren(message('error', limitMsg(error)));
            sentDone('Teşekkürler! Mesajın admine iletildi. Cevabı "Geri bildirimlerim" bölümünde görebilirsin.');
          });
        },
      }, msg, slot, h('div', { class: 'modal-actions' }, send)));
      msg.focus();
    } else if (tab === 'kelime') {
      body.replaceChildren(h('p', { class: 'muted' }, 'Yükleniyor…'));
      const lk = await loadLookups();
      const form = wordFields(c.word, lk);
      const note = h('input', { placeholder: 'İstersen kısa bir not ekle (zorunlu değil)', 'aria-label': 'Not' });
      const slot = h('div');
      const send = h('button', { class: 'btn', type: 'submit' }, me.isAdmin ? 'Kaydet' : 'Admine gönder');
      body.replaceChildren(h('form', {
        class: 'fb-form-wrap', onsubmit: (e) => {
          e.preventDefault();
          const { data, error: err } = form.read();
          if (err) return slot.replaceChildren(message('error', err));
          if (FIELDS.every(([k]) => sameValue(k, data[k], c.word[k]))) return slot.replaceChildren(message('error', 'Hiçbir bilgiyi değiştirmedin.'));
          busy(send, async () => {
            const { error } = await sb.from('feedback').insert({ kind: 'kelime', word_id: c.word.id, proposed: data, message: note.value.trim() || null });
            if (error) return slot.replaceChildren(message('error', limitMsg(error)));
            if (me.isAdmin) Object.assign(c.word, data); // oyundaki kopya da güncellensin
            sentDone(me.isAdmin ? 'Kelime güncellendi.' : 'Önerin admine gönderildi.' + (c.onSent ? ' Bu soru sayılmadı.' : ''));
            c.onSent?.();
          });
        },
      },
      h('p', { class: 'muted' }, 'Hatalı bilgiyi düzelt ve gönder. ' + (me.isAdmin ? 'Admin olduğun için değişiklik hemen kaydedilir.' : 'Admin onaylarsa kelime güncellenir.') + (c.onSent ? ' Bu soruya verdiğin cevap sayılmaz.' : '')),
      form.node, note, slot, h('div', { class: 'modal-actions' }, send)));
    } else {
      body.replaceChildren(h('p', { class: 'muted' }, 'Yükleniyor…'));
      const { data, error } = await sb.from('feedback').select('id, kind, word_id, message, proposed, final, status, admin_reply, created_at, user_seen')
        .eq('user_id', me.id).order('created_at', { ascending: false }).limit(50);
      if (error) return body.replaceChildren(message('error', trError(error)));
      body.replaceChildren(...(data.length ? data.map((f) => h('div', { class: 'fb-item' + (f.user_seen ? '' : ' new') },
        h('div', { class: 'fb-item-head' },
          h('b', {}, f.kind === 'kelime' ? `Kelime önerisi: ${f.proposed?.en || ''}` : 'Yorum'),
          statusChip(f.status), h('span', { class: 'muted small' }, fmtDate(f.created_at))),
        f.message && h('p', {}, f.message),
        f.admin_reply && h('div', { class: 'fb-reply' }, h('b', {}, 'Admin: '), f.admin_reply)))
        : [h('p', { class: 'muted' }, 'Henüz geri bildirim göndermedin.')]));
      if (data.some((f) => !f.user_seen)) { await sb.rpc('mark_feedback_seen'); if (dot) dot.hidden = true; }
    }
  };

  const bg = h('div', { class: 'modal-bg', onclick: (e) => e.target === bg && close() },
    h('div', { class: 'modal fb-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Geri bildirim' },
      h('div', { class: 'fb-head' }, h('h2', {}, 'Geri bildirim'),
        h('button', { type: 'button', class: 'btn ghost small', 'aria-label': 'Kapat', onclick: close }, '✕')),
      tabsEl, body));
  document.body.append(bg);
  drawTabs(); draw();
}
