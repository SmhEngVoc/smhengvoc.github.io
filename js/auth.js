// Giriş, kayıt, kod doğrulama, şifre sıfırlama ve misafir ekranları
import { sb, trError } from './sb.js';
import { h, mount, brand, field, passwordInput, busy, setMsg, toast } from './ui.js';
import { go } from './app.js';
import { installButton } from './install.js';

const EMAIL_KEY = 'mme.pendingEmail';
const remember = (email) => { try { localStorage.setItem(EMAIL_KEY, email); } catch {} };
const recalled = () => { try { return localStorage.getItem(EMAIL_KEY) || ''; } catch { return ''; } };
const forget = () => { try { localStorage.removeItem(EMAIL_KEY); } catch {} };

const emailInput = (value = '') =>
  h('input', { type: 'email', autocomplete: 'email', inputmode: 'email', required: true, value, placeholder: 'ornek@gmail.com' });

// ---------------------------------------------------------------- GİRİŞ
export function loginScreen(notice) {
  const slot = h('div');
  const email = emailInput(recalled());
  const pw = passwordInput();
  const submit = h('button', { class: 'btn', type: 'submit' }, 'Giriş yap');

  const form = h('form', {
    class: 'card',
    onsubmit: (e) => {
      e.preventDefault();
      busy(submit, async () => {
        setMsg(slot);
        const addr = email.value.trim();
        const { error } = await sb.auth.signInWithPassword({ email: addr, password: pw.input.value });
        if (error) {
          if (/email not confirmed/i.test(error.message)) {
            remember(addr);
            await sb.auth.resend({ type: 'signup', email: addr }).catch(() => {});
            return go('dogrula', { info: 'Hesabın henüz doğrulanmamış. E-postana yeni bir kod gönderdik.' });
          }
          return setMsg(slot, 'error', trError(error));
        }
        forget();
        go('menu');
      });
    },
  },
    slot,
    field('E-posta', email),
    field('Şifre', pw),
    submit,
    h('div', { class: 'links' },
      h('button', { type: 'button', onclick: () => go('sifremi-unuttum', { email: email.value.trim() }) }, 'Şifremi unuttum'),
      h('button', { type: 'button', onclick: () => go('kayit', { email: email.value.trim() }) }, 'Hesap oluştur')),
  );
  if (notice) setMsg(slot, notice.type, notice.text);

  const guestBtn = h('button', { class: 'btn secondary', type: 'button' }, 'Üye olmadan dene');
  guestBtn.addEventListener('click', () => busy(guestBtn, async () => {
    const { error } = await sb.auth.signInAnonymously();
    if (error) return toast(trError(error));
    go('menu');
  }));

  mount(
    brand(),
    h('h1', {}, 'Tekrar hoş geldin'),
    h('p', { class: 'lead' }, 'Kaldığın yerden devam etmek için giriş yap.'),
    form,
    h('div', { class: 'divider' }, 'ya da'),
    guestBtn,
    h('p', { class: 'muted center mt' }, 'Misafir olarak her oyunu günde 3 kez oynayabilirsin. İlerlemen kaydedilmez.'),
    installButton(),
  );
}

// ---------------------------------------------------------------- KAYIT
export function signupScreen({ email: prefill = '' } = {}) {
  const slot = h('div');
  const email = emailInput(prefill);
  const pw = passwordInput({ autocomplete: 'new-password' });
  const pw2 = passwordInput({ autocomplete: 'new-password' });
  const submit = h('button', { class: 'btn', type: 'submit' }, 'Kayıt ol');

  const form = h('form', {
    class: 'card',
    onsubmit: (e) => {
      e.preventDefault();
      if (pw.input.value !== pw2.input.value) return setMsg(slot, 'error', 'Şifreler birbirini tutmuyor.');
      if (pw.input.value.length < 6) return setMsg(slot, 'error', 'Şifre en az 6 karakter olmalı.');
      busy(submit, async () => {
        setMsg(slot);
        const addr = email.value.trim();
        // Misafir oturumu açıksa önce kapat: misafir ilerlemesi taşınmıyor
        const { data: { user: current } } = await sb.auth.getUser();
        if (current?.is_anonymous) await sb.auth.signOut();

        const { data, error } = await sb.auth.signUp({ email: addr, password: pw.input.value });
        if (error) return setMsg(slot, 'error', trError(error));
        // Doğrulanmış bir hesap zaten varsa Supabase hata vermez, boş kimlik listesi döner
        if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
          return setMsg(slot, 'error', 'Bu e-posta ile zaten bir hesap var. Giriş yapmayı dene.');
        }
        remember(addr);
        go('dogrula', { info: `${addr} adresine 6 haneli bir kod gönderdik.` });
      });
    },
  },
    slot,
    field('E-posta', email, 'Doğrulama kodu bu adrese gönderilecek.'),
    field('Şifre', pw, 'En az 6 karakter.'),
    field('Şifre (tekrar)', pw2),
    submit,
    h('div', { class: 'links' },
      h('button', { type: 'button', onclick: () => go('giris') }, '← Girişe dön')),
  );

  mount(
    brand(),
    h('h1', {}, 'Hesap oluştur'),
    h('p', { class: 'lead' }, 'İlerlemen kaydedilsin, telefonda ve bilgisayarda kaldığın yerden devam et.'),
    form,
  );
}

// ---------------------------------------------------------------- KOD DOĞRULAMA
export function verifyScreen({ info } = {}) {
  const addr = recalled();
  if (!addr) return go('giris');

  const slot = h('div');
  const code = h('input', {
    class: 'code-input', type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code',
    pattern: '[0-9]*', maxlength: 6, required: true, placeholder: '••••••',
  });
  const submit = h('button', { class: 'btn', type: 'submit' }, 'Doğrula');

  const verify = () => busy(submit, async () => {
    setMsg(slot);
    const token = code.value.replace(/\D/g, '');
    if (token.length !== 6) return setMsg(slot, 'error', 'Kod 6 haneli olmalı.');
    let { error } = await sb.auth.verifyOtp({ email: addr, token, type: 'email' });
    if (error) ({ error } = await sb.auth.verifyOtp({ email: addr, token, type: 'signup' }));
    if (error) return setMsg(slot, 'error', trError(error));
    forget();
    toast('Hesabın aktif! Hoş geldin.');
    go('menu');
  });

  code.addEventListener('input', () => {
    code.value = code.value.replace(/\D/g, '').slice(0, 6);
    if (code.value.length === 6) verify();
  });

  // Yeniden gönder: 60 saniye beklemeli
  const resend = h('button', { type: 'button', class: 'link-btn' });
  let left = 60, timer;
  const tick = () => {
    resend.disabled = left > 0;
    resend.textContent = left > 0 ? `Yeni kod iste (${left} sn sonra)` : 'Yeni kod gönder';
    if (left-- > 0) timer = setTimeout(tick, 1000);
  };
  tick();
  resend.addEventListener('click', async () => {
    const { error } = await sb.auth.resend({ type: 'signup', email: addr });
    if (error) return setMsg(slot, 'error', trError(error));
    setMsg(slot, 'ok', 'Yeni kod gönderildi. Gelen kutunu (ve gereksiz klasörünü) kontrol et.');
    clearTimeout(timer); left = 60; tick();
  });

  const form = h('form', { class: 'card', onsubmit: (e) => { e.preventDefault(); verify(); } },
    slot,
    field('Doğrulama kodu', code),
    submit,
    h('div', { class: 'links' },
      h('button', { type: 'button', onclick: () => { clearTimeout(timer); forget(); go('kayit'); } }, 'E-postayı değiştir'),
      resend),
  );
  if (info) setMsg(slot, 'info', info);

  mount(
    brand(),
    h('h1', {}, 'E-postanı doğrula'),
    h('p', { class: 'lead' }, h('b', {}, addr), ' adresine gelen 6 haneli kodu yaz. Mail birkaç dakika sürebilir; gereksiz (spam) klasörüne de bak. Kod 60 dakika geçerlidir; yeni kod istersen eskisi geçersiz olur.'),
    form,
  );
}

// ---------------------------------------------------------------- ŞİFREMİ UNUTTUM
export function forgotScreen({ email: prefill = '' } = {}) {
  const slot = h('div');
  const email = emailInput(prefill);
  const submit = h('button', { class: 'btn', type: 'submit' }, 'Sıfırlama linki gönder');

  const form = h('form', {
    class: 'card',
    onsubmit: (e) => {
      e.preventDefault();
      busy(submit, async () => {
        setMsg(slot);
        const redirectTo = location.origin + location.pathname;
        const { error } = await sb.auth.resetPasswordForEmail(email.value.trim(), { redirectTo });
        if (error) return setMsg(slot, 'error', trError(error));
        setMsg(slot, 'ok', 'Bu adrese kayıtlı bir hesap varsa şifre sıfırlama linki gönderdik. Mailindeki linke tıkla.');
      });
    },
  },
    slot,
    field('E-posta', email),
    submit,
    h('div', { class: 'links' }, h('button', { type: 'button', onclick: () => go('giris') }, '← Girişe dön')),
  );

  mount(
    brand(),
    h('h1', {}, 'Şifreni mi unuttun?'),
    h('p', { class: 'lead' }, 'E-posta adresini yaz, yeni şifre belirlemen için bir link gönderelim.'),
    form,
  );
}

// ---------------------------------------------------------------- YENİ ŞİFRE (linkten gelince)
export function newPasswordScreen() {
  const slot = h('div');
  const pw = passwordInput({ autocomplete: 'new-password' });
  const pw2 = passwordInput({ autocomplete: 'new-password' });
  const submit = h('button', { class: 'btn', type: 'submit' }, 'Şifreyi kaydet');

  const form = h('form', {
    class: 'card',
    onsubmit: (e) => {
      e.preventDefault();
      if (pw.input.value !== pw2.input.value) return setMsg(slot, 'error', 'Şifreler birbirini tutmuyor.');
      busy(submit, async () => {
        const { error } = await sb.auth.updateUser({ password: pw.input.value });
        if (error) return setMsg(slot, 'error', trError(error));
        toast('Şifren güncellendi.');
        go('menu');
      });
    },
  },
    slot,
    field('Yeni şifre', pw, 'En az 6 karakter.'),
    field('Yeni şifre (tekrar)', pw2),
    submit,
  );

  mount(brand(), h('h1', {}, 'Yeni şifre belirle'), h('p', { class: 'lead' }, 'Hesabın için yeni bir şifre yaz.'), form);
}
