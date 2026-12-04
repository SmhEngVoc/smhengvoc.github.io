// Kelime listeleri (etiketler): Favoriler, Daha sık sor, Bir daha sorma ve kullanıcının kendi listeleri
import { h, mount, toast, busy, message } from './ui.js';
import { sb, getProfile, trError } from './sb.js';
import { go } from './app.js';
import { currentWord, pauseGameClock, resumeGameClock } from './feedback.js';
import { fetchAll, gameTop } from './game.js';

export const LIST_ICON = { fav: '⭐', often: '🔁', never: '🚫', custom: '🏷️' };
const HINT = {
  fav: 'Önemli bulduğun kelimeler',
  often: 'Tekli oyunlarda daha sık sorulur',
  never: 'Tekli oyunlarda hiç sorulmaz',
};
export const PICK_KEY = 'mme.list.pick';

const listErr = (e) => {
  const m = e?.message || '';
  if (m.includes('LIST_EXISTS')) return 'Bu adda bir listen zaten var.';
  if (m.includes('LIST_LIMIT')) return 'En fazla 30 liste oluşturabilirsin.';
  if (m.includes('BAD_NAME')) return 'Liste adı 1–40 karakter olmalı.';
  if (m.includes('LIST_FULL')) return 'Bir listeye en fazla 5000 kelime eklenebilir.';
  if (m.includes('LIST_NOT_FOUND')) return 'Liste bulunamadı; sayfayı yenile.';
  if (m.includes('GUEST')) return 'Listeler üyelere özel.';
  return trError(e);
};

// ---------------------------------------------------------------- veri
let cache = null; // { uid, lists: [{ id, kind, name, words: Set }] }
export async function loadLists(me, force = false) {
  if (!me || me.isGuest) return null;
  if (cache && cache.uid === me.id && !force) return cache;
  const { data, error } = await sb.rpc('my_lists');
  if (error) throw error;
  cache = { uid: me.id, lists: (data || []).map((l) => ({ ...l, words: new Set(l.words) })) };
  return cache;
}
const byKind = (st, k) => st?.lists.find((l) => l.kind === k);
export const neverSet = (st) => byKind(st, 'never')?.words || null;
export const oftenSet = (st) => byKind(st, 'often')?.words || null;
// Oyunda kaynak olarak seçilebilen listeler ("Bir daha sorma" hariç)
export const playableLists = (st) => (st?.lists || []).filter((l) => l.kind !== 'never');

async function setInList(st, list, wordId, on) {
  const other = list.kind === 'never' ? byKind(st, 'often') : list.kind === 'often' ? byKind(st, 'never') : null;
  const had = list.words.has(wordId), otherHad = other?.words.has(wordId);
  if (on) { list.words.add(wordId); other?.words.delete(wordId); } else list.words.delete(wordId);
  const { error } = await sb.rpc('list_set', { p_list: list.id, p_word: wordId, p_on: on });
  if (error) {
    if (had) list.words.add(wordId); else list.words.delete(wordId);
    if (otherHad) other.words.add(wordId);
    throw error;
  }
}
// Belirli türdeki (fav, often, never) sabit listeye ekle/çıkar
export async function setKind(me, kind, wordId, on) {
  const st = await loadLists(me);
  const l = byKind(st, kind);
  if (!l) return false;
  await setInList(st, l, wordId, on);
  return on;
}
export const inKind = (kind, wordId) => !!byKind(cache, kind)?.words.has(wordId);
async function createList(st, name) {
  const { data, error } = await sb.rpc('list_create', { p_name: name });
  if (error) throw error;
  const l = { ...data, words: new Set() };
  st.lists.push(l);
  return l;
}

// ---------------------------------------------------------------- oyunlardaki düğme
let fab, member = false;
export function tagFab() {
  fab = h('button', {
    type: 'button', class: 'tag-fab', hidden: true, 'aria-label': 'Bu kelimeyi listeye ekle', title: 'Bu kelimeyi listeye ekle',
    onclick: () => { const w = currentWord(); if (w) openTagSheet(w); },
  }, '🏷️');
  setInterval(refreshFab, 500);
  return fab;
}
export function setTagMember(me) { member = !!me && !me.isGuest; refreshFab(); }
function refreshFab() {
  if (!fab) return;
  const w = member ? currentWord() : null;
  fab.hidden = !w || !!document.querySelector('.modal-bg');
  if (w) fab.classList.toggle('has', !!cache?.lists.some((l) => l.words.has(w.id)));
}

function modalShell(label, onClose) {
  const close = () => { bg.remove(); document.removeEventListener('keydown', esc); onClose?.(); };
  const esc = (e) => { if (e.key === 'Escape') close(); };
  const box = h('div', { class: 'modal tag-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': label });
  const bg = h('div', { class: 'modal-bg', onclick: (e) => e.target === bg && close() }, box);
  document.body.append(bg);
  document.addEventListener('keydown', esc);
  return { box, close };
}

export async function openTagSheet(w) {
  const me = await getProfile();
  if (!me || me.isGuest) return toast('Listeler üyelere özel.');
  pauseGameClock();
  const { box, close } = modalShell('Kelimeyi listeye ekle', () => { resumeGameClock(); refreshFab(); });
  const body = h('div', { class: 'tag-body' }, h('p', { class: 'muted' }, 'Yükleniyor…'));
  box.append(
    h('div', { class: 'tag-head' },
      h('div', { class: 'grow' }, h('b', { class: 'tag-word' }, w.en), h('div', { class: 'muted small' }, (w.tr || []).join(', '))),
      h('button', { class: 'btn ghost small', type: 'button', onclick: close }, 'Kapat')),
    body);
  let st;
  try { st = await loadLists(me); } catch (e) { return body.replaceChildren(message('error', listErr(e))); }

  const name = h('input', { type: 'text', maxlength: 40, placeholder: 'Yeni liste adı (ör. Zor fiiller)', 'aria-label': 'Yeni liste adı' });
  const add = h('button', { class: 'btn small', type: 'submit' }, 'Oluştur ve ekle');
  const form = h('form', { class: 'tag-new', onsubmit: (e) => {
    e.preventDefault();
    if (!name.value.trim()) return name.focus();
    busy(add, async () => {
      try { const l = await createList(st, name.value); await setInList(st, l, w.id, true); name.value = ''; draw(); }
      catch (err) { toast(listErr(err), 4000); }
    });
  } }, name, add);

  const listBox = h('div', { class: 'tag-list' });
  const draw = () => listBox.replaceChildren(...st.lists.map((l) => {
    const on = l.words.has(w.id);
    return h('button', {
      type: 'button', class: 'tag-item k-' + l.kind + (on ? ' on' : ''), 'aria-pressed': String(on),
      onclick: (e) => busy(e.currentTarget, async () => {
        try { await setInList(st, l, w.id, !on); } catch (err) { toast(listErr(err), 4000); }
        draw();
      }),
    },
      h('span', { class: 'tag-ico', 'aria-hidden': 'true' }, LIST_ICON[l.kind]),
      h('span', { class: 'grow' }, h('span', { class: 'tag-name' }, l.name), HINT[l.kind] ? h('span', { class: 'muted small tag-hint' }, HINT[l.kind]) : null),
      h('span', { class: 'tag-check', 'aria-hidden': 'true' }, on ? '✓' : '+'));
  }));
  draw();
  body.replaceChildren(listBox, form,
    h('p', { class: 'muted small', style: 'margin:10px 0 0' }, '"Bir daha sorma" ile "Daha sık sor" aynı anda seçilemez. Listelerini ana menüdeki 🏷️ Listelerim sayfasından düzenleyebilirsin.'));
}

// ---------------------------------------------------------------- Listelerim sayfası
function askName(title, value = '') {
  return new Promise((resolve) => {
    let done = false;
    const inp = h('input', { type: 'text', maxlength: 40, value, 'aria-label': 'Liste adı' });
    const { box, close } = modalShell(title, () => { if (!done) resolve(null); });
    box.append(h('form', { onsubmit: (e) => { e.preventDefault(); done = true; close(); resolve(inp.value.trim() || null); } },
      h('h3', { style: 'margin:0 0 10px' }, title), inp,
      h('div', { class: 'modal-actions' },
        h('button', { class: 'btn secondary small', type: 'button', onclick: close }, 'Vazgeç'),
        h('button', { class: 'btn small', type: 'submit' }, 'Kaydet'))));
    inp.focus(); inp.select();
  });
}
function askConfirm(text, ok) {
  return new Promise((resolve) => {
    let done = false;
    const { box, close } = modalShell(ok, () => { if (!done) resolve(false); });
    box.append(h('p', {}, text), h('div', { class: 'modal-actions' },
      h('button', { class: 'btn secondary small', type: 'button', onclick: close }, 'Vazgeç'),
      h('button', { class: 'btn danger small', type: 'button', onclick: () => { done = true; close(); resolve(true); } }, ok)));
  });
}

export async function listsScreen() {
  const me = await getProfile();
  if (!me) return go('giris');
  if (me.isGuest) { toast('Listeler üyelere özel. Üye olursan kelimeleri listelere ekleyebilirsin.'); return go('menu'); }
  mount(gameTop('Listelerim'), h('div', { class: 'splash' }, h('div', { class: 'logo-mark' }, '🏷️')));
  let st, words;
  try {
    [st, words] = await Promise.all([
      loadLists(me, true),
      fetchAll(() => sb.from('words').select('id, en, tr, level').order('id')),
    ]);
  } catch (e) { return mount(gameTop('Listelerim'), message('error', listErr(e))); }
  const wm = new Map(words.map((w) => [w.id, w]));
  const open = new Set();

  const draw = () => {
    const name = h('input', { type: 'text', maxlength: 40, placeholder: 'Yeni liste adı', 'aria-label': 'Yeni liste adı' });
    const add = h('button', { class: 'btn small', type: 'submit' }, '+ Liste oluştur');
    mount(
      gameTop('Listelerim'),
      h('p', { class: 'muted' }, 'Oyun oynarken sağ alttaki 🏷️ düğmesiyle o anki kelimeyi istediğin listeye ekleyebilirsin. Bir listeyi seçip sadece o listedeki kelimelerle oynayabilirsin.'),
      h('form', { class: 'tag-new card', onsubmit: (e) => {
        e.preventDefault();
        if (!name.value.trim()) return name.focus();
        busy(add, async () => {
          try { const l = await createList(st, name.value); open.add(l.id); toast(`"${l.name}" listesi oluşturuldu.`); draw(); }
          catch (err) { toast(listErr(err), 4000); }
        });
      } }, name, add),
      h('div', { class: 'wl-lists' }, st.lists.map((l) => listCard(l))),
    );
  };

  const listCard = (l) => {
    const never = neverSet(st);
    const items = [...l.words].map((id) => wm.get(id)).filter(Boolean).sort((a, b) => a.en.localeCompare(b.en, 'en'));
    const rowsBox = h('div', { class: 'wl-words' });
    const drawRows = (q = '') => {
      const f = q.trim().toLocaleLowerCase('tr');
      const shown = f ? items.filter((w) => w.en.toLowerCase().includes(f) || (w.tr || []).some((t) => t.toLocaleLowerCase('tr').includes(f))) : items;
      rowsBox.replaceChildren(...(shown.length ? shown.map((w) => h('div', { class: 'wl-word' },
        h('span', { class: 'grow' }, h('b', {}, w.en), h('span', { class: 'muted' }, ' — ' + (w.tr || []).join(', ')),
          l.kind !== 'never' && never?.has(w.id) ? h('span', { class: 'wl-never', title: 'Bu kelime "Bir daha sorma" listesinde, oyunlarda sorulmaz' }, ' 🚫') : null),
        h('span', { class: 'chip soft' }, w.level),
        h('button', { class: 'btn ghost small wl-x', type: 'button', 'aria-label': `${w.en} kelimesini listeden çıkar`, title: 'Listeden çıkar',
          onclick: (e) => busy(e.currentTarget, async () => {
            try { await setInList(st, l, w.id, false); toast(`"${w.en}" listeden çıkarıldı.`); draw(); }
            catch (err) { toast(listErr(err), 4000); }
          }) }, '✕')))
        : [h('p', { class: 'muted small' }, items.length ? 'Aramana uyan kelime yok.' : 'Bu liste boş. Oyun oynarken 🏷️ düğmesiyle kelime ekleyebilirsin.')]));
    };
    drawRows();
    const search = items.length > 12 ? h('input', { type: 'search', placeholder: 'Listede ara…', 'aria-label': 'Listede ara', oninput: (e) => drawRows(e.target.value) }) : null;
    const d = h('details', { class: 'card wl-card k-' + l.kind, open: open.has(l.id) },
      h('summary', {},
        h('span', { class: 'tag-ico', 'aria-hidden': 'true' }, LIST_ICON[l.kind]),
        h('span', { class: 'grow' }, h('b', {}, l.name), HINT[l.kind] ? h('div', { class: 'muted small' }, HINT[l.kind]) : null),
        h('span', { class: 'wl-count' }, `${l.words.size} kelime`)),
      h('div', { class: 'wl-actions' },
        l.kind !== 'never' ? h('button', { class: 'btn small', type: 'button', disabled: !items.length, onclick: () => {
          try { sessionStorage.setItem(PICK_KEY, String(l.id)); } catch {}
          toast(`Bir oyun seç; "${l.name}" listesi seçili gelecek.`, 4000);
          go('menu');
        } }, '▶ Bu listeyle oyna') : null,
        l.kind === 'custom' ? h('button', { class: 'btn ghost small', type: 'button', onclick: async () => {
          const n = await askName('Listenin adını değiştir', l.name);
          if (!n || n === l.name) return;
          const { error } = await sb.rpc('list_rename', { p_list: l.id, p_name: n });
          if (error) return toast(listErr(error), 4000);
          l.name = n; draw();
        } }, '✏️ Adını değiştir') : null,
        l.kind === 'custom' ? h('button', { class: 'btn ghost small wl-del', type: 'button', onclick: async () => {
          if (!(await askConfirm(`"${l.name}" listesi silinsin mi? İçindeki ${l.words.size} kelime sadece bu listeden çıkar; kelimeler ve diğer listelerin etkilenmez.`, 'Sil'))) return;
          const { error } = await sb.rpc('list_delete', { p_list: l.id });
          if (error) return toast(listErr(error), 4000);
          st.lists = st.lists.filter((x) => x !== l); toast('Liste silindi.'); draw();
        } }, '🗑 Sil') : null),
      search, rowsBox);
    d.addEventListener('toggle', () => (d.open ? open.add(l.id) : open.delete(l.id)));
    return d;
  };
  draw();
}
