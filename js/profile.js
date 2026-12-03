// Profilim: takma ad ve şifre değiştirme
import { h, mount, field, passwordInput, busy, setMsg, toast } from './ui.js';
import { go } from './app.js';
import { sb, getProfile, trError } from './sb.js';
import { gameTop } from './game.js';

export const displayName = (me) => me?.nickname || (me?.email ? me.email.split('@')[0] : '');

const nickError = (e) => {
  const m = e?.message || '';
  if (m.includes('NICK_LEN')) return 'Ad en fazla 30 karakter olabilir.';
  if (m.includes('GUEST')) return 'Misafirler ad belirleyemez. Önce üye ol.';
  return trError(e);
};

export async function profileScreen() {
  const me = await getProfile();
  if (!me) return go('giris');
  if (me.isGuest) return go('menu');

  // ---- Takma ad
  const nickSlot = h('div');
  const nick = h('input', {
    type: 'text', maxlength: 30, value: me.nickname || '', autocomplete: 'nickname',
    placeholder: me.email ? me.email.split('@')[0] : 'Adın',
  });
  const nickBtn = h('button', { class: 'btn', type: 'submit' }, 'Adımı kaydet');
  const nickForm = h('form', {
    class: 'card',
    onsubmit: (e) => {
      e.preventDefault();
      busy(nickBtn, async () => {
        const { data, error } = await sb.rpc('set_my_nickname', { p_nick: nick.value });
        if (error) return setMsg(nickSlot, 'error', nickError(error));
        nick.value = data || '';
        setMsg(nickSlot, 'ok', data ? `Artık sana "${data}" diye sesleneceğiz.` : 'Ad silindi; e-posta adın kullanılacak.');
        toast('Adın kaydedildi.');
      });
    },
  },
    h('h3', { class: 'card-h' }, '👤 Adın'),
    nickSlot,
    field('Görünen ad', nick, 'Ana sayfadaki "Merhaba" yazısında ve "Birlikte Oyna" odalarında bu ad görünür. Boş bırakırsan e-posta adının ilk kısmı kullanılır.'),
    nickBtn);

  // ---- Şifre
  const pwSlot = h('div');
  const cur = passwordInput({ autocomplete: 'current-password' });
  const pw = passwordInput({ autocomplete: 'new-password' });
  const pw2 = passwordInput({ autocomplete: 'new-password' });
  const pwBtn = h('button', { class: 'btn', type: 'submit' }, 'Şifremi değiştir');
  const pwForm = h('form', {
    class: 'card',
    onsubmit: (e) => {
      e.preventDefault();
      if (pw.input.value !== pw2.input.value) return setMsg(pwSlot, 'error', 'Yeni şifreler birbirini tutmuyor.');
      if (pw.input.value === cur.input.value) return setMsg(pwSlot, 'error', 'Yeni şifre eskisinden farklı olmalı.');
      busy(pwBtn, async () => {
        // Önce mevcut şifre doğrulanır; böylece açık unutulan bir cihazda başkası şifreyi değiştiremez
        const chk = await sb.auth.signInWithPassword({ email: me.email, password: cur.input.value });
        if (chk.error) {
          const m = (chk.error.message || '').toLowerCase();
          return setMsg(pwSlot, 'error', m.includes('invalid login') ? 'Mevcut şifren hatalı.' : trError(chk.error));
        }
        const { error } = await sb.auth.updateUser({ password: pw.input.value });
        if (error) return setMsg(pwSlot, 'error', trError(error));
        [cur, pw, pw2].forEach((x) => (x.input.value = ''));
        setMsg(pwSlot, 'ok', 'Şifren değiştirildi. Bir dahaki girişte yeni şifreni kullan.');
        toast('Şifren değiştirildi.');
      });
    },
  },
    h('h3', { class: 'card-h' }, '🔑 Şifre değiştir'),
    pwSlot,
    field('Mevcut şifre', cur),
    field('Yeni şifre', pw, 'En az 6 karakter.'),
    field('Yeni şifre (tekrar)', pw2),
    pwBtn);

  mount(
    gameTop('Profilim'),
    h('p', { class: 'muted center profile-mail' }, 'E-posta: ', h('b', {}, me.email || '')),
    nickForm,
    pwForm,
  );
}
